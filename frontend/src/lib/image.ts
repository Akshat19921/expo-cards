// Photo handling: shrink on the phone before storing or sending.
import type { Img } from './db';

const MAX_EDGE = 1600;
const QUALITY = 0.8;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not open this photo.'));
    img.src = src;
  });
}

function drawScaled(source: CanvasImageSource, w: number, h: number, maxEdge: number, quality: number): string {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(source, 0, 0, cw, ch);
  return canvas.toDataURL('image/jpeg', quality);
}

function strip(dataUrl: string): string { return dataUrl.slice(dataUrl.indexOf(',') + 1); }

/** Compress a camera/file photo: max 1600px long edge, JPEG 0.8. Browsers apply EXIF rotation when drawing. */
export async function compressFile(file: File | Blob): Promise<{ img: Img; thumb: string }> {
  const url = URL.createObjectURL(file);
  try {
    const el = await loadImage(url);
    const w = el.naturalWidth, h = el.naturalHeight;
    return {
      img: { data: strip(drawScaled(el, w, h, MAX_EDGE, QUALITY)), mime: 'image/jpeg' },
      thumb: drawScaled(el, w, h, 200, 0.6)
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Grab the current frame of a live camera <video>. */
export function captureVideoFrame(video: HTMLVideoElement): { img: Img; thumb: string } {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) throw new Error('Camera is not ready yet.');
  return {
    img: { data: strip(drawScaled(video, w, h, MAX_EDGE, QUALITY)), mime: 'image/jpeg' },
    thumb: drawScaled(video, w, h, 200, 0.6)
  };
}

export function dataUrl(img: Img | undefined): string {
  return img ? 'data:' + img.mime + ';base64,' + img.data : '';
}
