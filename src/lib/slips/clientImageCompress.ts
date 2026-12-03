'use client';

export interface CompressedSlipImage {
  base64: string;
  mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
  byteLength: number;
  width: number;
  height: number;
  wasCompressed: boolean;
}

const ACCEPTED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image. Please use PNG, JPG, or WebP.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Compresses and resizes PNG, JPG, or WebP bet slip images on the client so
 * every upload stays safely under 1.5 MB (well below Vercel's ~4.5 MB limit).
 */
export async function compressSlipImageClient(
  file: Blob,
  maxBytes: number = 1_500_000
): Promise<CompressedSlipImage> {
  const mime = (file.type || '').toLowerCase();
  if (mime && !ACCEPTED_MIME_TYPES.has(mime)) {
    throw new Error('Unsupported file format. Please upload PNG, JPG, or WebP.');
  }

  const img = await loadImageFromBlob(file);
  const origW = img.naturalWidth || img.width || 1200;
  const origH = img.naturalHeight || img.height || 1600;

  // Keep sharp legible text for small/medium receipts that already fit under maxBytes
  if (
    file.size > 0 &&
    file.size <= maxBytes &&
    Math.max(origW, origH) <= 2200 &&
    (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp')
  ) {
    return {
      base64: await blobToBase64(file),
      mimeType: mime === 'image/png' ? 'image/png' : mime === 'image/webp' ? 'image/webp' : 'image/jpeg',
      byteLength: file.size,
      width: origW,
      height: origH,
      wasCompressed: false,
    };
  }

  const maxDimCandidates = [2000, 1600, 1280, 1024];
  const qualityCandidates = [0.88, 0.78, 0.68, 0.56];

  for (const maxDim of maxDimCandidates) {
    const scale = Math.min(1, maxDim / Math.max(origW, origH));
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas compression unavailable in this browser.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    for (const q of qualityCandidates) {
      const webpBlob = await canvasToBlob(canvas, 'image/webp', q);
      if (webpBlob && webpBlob.size <= maxBytes) {
        return {
          base64: await blobToBase64(webpBlob),
          mimeType: 'image/webp',
          byteLength: webpBlob.size,
          width: targetW,
          height: targetH,
          wasCompressed: true,
        };
      }
      const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', q);
      if (jpegBlob && jpegBlob.size <= maxBytes) {
        return {
          base64: await blobToBase64(jpegBlob),
          mimeType: 'image/jpeg',
          byteLength: jpegBlob.size,
          width: targetW,
          height: targetH,
          wasCompressed: true,
        };
      }
    }
  }

  throw new Error('Image remains larger than 1.5 MB after compression. Please crop the slip tighter.');
}
