// src/whisperTranscribe.ts
//
// Phase 2 — local Whisper, for browsers without (or that fail) the
// Web Speech API. Runs entirely client-side via transformers.js/WASM:
// the model downloads once (browser-cached after that) and every
// transcription after that happens on-device, no server, no per-call
// cost. This is genuinely "local" in the sense the option was pitched
// — not a hosted Whisper API behind the scenes.
//
// Trade-off against Phase 1: no live interim text (there's nothing to
// show until the recording stops and the model finishes), and the
// first use on a given browser has to download the model — small for
// whisper-tiny, but not instant.

import { pipeline, type AutomaticSpeechRecognitionPipeline } from "@xenova/transformers";

const WHISPER_MODEL = "Xenova/whisper-tiny.en";

let transcriberPromise: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function getTranscriber(): Promise<AutomaticSpeechRecognitionPipeline> {
  if (!transcriberPromise) {
    transcriberPromise = pipeline("automatic-speech-recognition", WHISPER_MODEL);
  }
  return transcriberPromise;
}

/** Warms up the model in the background — call this as soon as it's
 *  clear Whisper mode will be used (e.g. on mic button mount), so the
 *  download/load isn't sitting on the critical path of someone's
 *  first actual recording. */
export function preloadWhisper(): void {
  void getTranscriber();
}

async function resampleTo16kMono(buffer: AudioBuffer): Promise<Float32Array> {
  const targetRate = 16000;

  if (buffer.sampleRate === targetRate && buffer.numberOfChannels === 1) {
    return buffer.getChannelData(0);
  }

  const offlineContext = new OfflineAudioContext(
    1,
    Math.ceil(buffer.duration * targetRate),
    targetRate
  );

  const source = offlineContext.createBufferSource();
  source.buffer = buffer;
  source.connect(offlineContext.destination);
  source.start();

  const rendered = await offlineContext.startRendering();
  return rendered.getChannelData(0);
}

/** Transcribes a recorded audio clip entirely on-device. Whisper
 *  expects 16kHz mono PCM — whatever the mic actually recorded at
 *  gets decoded and resampled to that first. */
export async function transcribeAudioBlob(blob: Blob): Promise<string> {
  const audioContext = new AudioContext();

  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    const pcm = await resampleTo16kMono(audioBuffer);

    const transcriber = await getTranscriber();
    const result = await transcriber(pcm);

    const text = Array.isArray(result)
      ? result.map((entry) => entry.text).join(" ")
      : result.text;

    return (text ?? "").trim();
  } finally {
    void audioContext.close();
  }
}
