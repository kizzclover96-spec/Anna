// src/screenCapture.ts
//
// Grabs a single still frame from the active screen-share stream so
// it can be handed to Gemini as an image. Anna never records or
// streams the screen anywhere else — this is one frame, captured only
// at the moment a form-fill is requested, sent straight to the Gemini
// call, and never stored.

export async function captureScreenFrame(
  stream: MediaStream
): Promise<string | null> {
  const track = stream.getVideoTracks()[0];
  if (!track) return null;

  const video = document.createElement("video");
  video.srcObject = stream;
  video.muted = true;

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => {
      video.play().then(resolve).catch(reject);
    };
    video.onerror = () => reject(new Error("Could not read the shared screen."));
  });

  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return dataUrl.split(",")[1] ?? null;
}
