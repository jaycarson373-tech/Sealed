// Shrinks a picked image in the browser before upload, so any normal photo or
// artwork fits the host's request, file-size and pixel limits. The server still
// validates and re-encodes what it receives.
const MAX_SIDE = 1024;
const MAX_BYTES = 1_500_000;
const QUALITIES = [0.9, 0.8, 0.7, 0.6];
// WebP first; Safari cannot encode WebP and returns PNG, so JPEG is the last resort.
const FORMATS = ["image/webp", "image/png", "image/jpeg"];

function encode(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
}

export async function compressImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error("This image could not be read. Choose a PNG, JPG, WebP or GIF.");
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const type of FORMATS)
    for (const quality of QUALITIES) {
      const blob = await encode(canvas, type, quality);
      if (blob?.type === type && blob.size <= MAX_BYTES)
        return new File([blob], "coin." + type.slice(6), { type });
    }
  throw Error("This image could not be compressed under 1.5 MB. Choose a simpler image.");
}
