// src/useVoiceInput.ts
//
// One mic button, two engines underneath:
//
//   Phase 1 — the browser's built-in SpeechRecognition, when it
//             exists. Live interim text as you talk, zero setup,
//             but not every browser has it, and some route audio to
//             an online service to do the recognition rather than
//             handling it on-device.
//
//   Phase 2 — local Whisper (transformers.js/WASM, see
//             whisperTranscribe.ts) when SpeechRecognition isn't
//             available at all. Records with MediaRecorder, then
//             transcribes on-device once recording stops — no live
//             interim text (there's nothing to show until it's done),
//             but it works everywhere getUserMedia does, and every
//             transcription after the first model download runs
//             fully locally.
//
// Either way, the caller gets the same shape back: a final piece of
// text via onFinalText, called ready to hand straight to whatever
// already parses typed commands — nothing downstream needs to know
// which engine produced it.

import { useCallback, useEffect, useRef, useState } from "react";
import { preloadWhisper, transcribeAudioBlob } from "./whisperTranscribe";

export type VoiceMode = "browser" | "whisper" | "unsupported";

// The Web Speech API still isn't in the standard TS lib types.
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function useVoiceInput(onFinalText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  const RecognitionCtor = getSpeechRecognitionCtor();

  const mode: VoiceMode = RecognitionCtor
    ? "browser"
    : typeof navigator.mediaDevices?.getUserMedia === "function"
    ? "whisper"
    : "unsupported";

  // Get the Whisper model loading in the background the moment we know
  // it'll be needed, rather than making someone's first recording wait
  // on the download too.
  useEffect(() => {
    if (mode === "whisper") preloadWhisper();
  }, [mode]);

  const startBrowser = useCallback(() => {
    if (!RecognitionCtor) return;

    const recognition = new RecognitionCtor();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      let interim = "";
      let final = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          final += result[0].transcript;
        } else {
          interim += result[0].transcript;
        }
      }

      if (final.trim()) {
        setInterimText("");
        onFinalText(final.trim());
      } else {
        setInterimText(interim);
      }
    };

    recognition.onerror = () => {
      setError("Couldn't hear that — check your microphone permission.");
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    setError(null);
    setInterimText("");
    setListening(true);
    recognition.start();
  }, [RecognitionCtor, onFinalText]);

  const startWhisper = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setListening(false);

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });

        setTranscribing(true);
        transcribeAudioBlob(blob)
          .then((text) => {
            if (text) onFinalText(text);
          })
          .catch(() => {
            setError("Couldn't transcribe that locally — try again.");
          })
          .finally(() => {
            setTranscribing(false);
          });
      };

      mediaRecorderRef.current = recorder;
      setError(null);
      setListening(true);
      recorder.start();
    } catch {
      setError("Couldn't access your microphone — check permissions.");
    }
  }, [onFinalText]);

  const start = useCallback(() => {
    if (mode === "browser") startBrowser();
    else if (mode === "whisper") void startWhisper();
  }, [mode, startBrowser, startWhisper]);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
    mediaRecorderRef.current?.stop();
  }, []);

  return { mode, listening, transcribing, interimText, error, start, stop };
}
