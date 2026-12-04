'use client';

export type ClientSlipImageErrorCode =
  | 'UNSUPPORTED_IMAGE_TYPE'
  | 'IMAGE_TOO_LARGE'
  | 'IMAGE_DECODE_ERROR';

export class ClientSlipImageError extends Error {
  code: ClientSlipImageErrorCode;

  constructor(code: ClientSlipImageErrorCode, message: string) {
    super(message);
    this.name = 'ClientSlipImageError';
    this.code = code;
  }
}

export interface CompressedSlipImage {
  base64: string;
  mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
  byteLength: number;
  width: number;
  height: number;
  wasCompressed: boolean;
}

const ACCEPTED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_UPLOAD_WIDTH_PX = 1280;
const PRIMARY_JPEG_QUALITY = 0.8;
const MAX_HARD_FILE_BYTES = 25 * 1024 * 1024;
const MAX_CANVAS_HEIGHT_PX = 8192;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () =>
      reject(new ClientSlipImageError('IMAGE_DECODE_ERROR', 'Could not read image file. Please try another file.'));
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
      reject(
        new ClientSlipImageError(
          'UNSUPPORTED_IMAGE_TYPE',
          'Unsupported image type. Please upload a PNG, JPG, or WebP screenshot.'
        )
      );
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
 * Resizes slip images to max width 1280px and encodes as JPEG quality 0.8 before upload,
 * reducing Gemini payload/tokens and latency while keeping legs sharp.
 */
export async function compressSlipImageClient(
  file: Blob,
  maxBytes: number = 1_500_000
): Promise<CompressedSlipImage> {
  const mime = (file.type || '').toLowerCase().trim();
  if (mime && !ACCEPTED_MIME_TYPES.has(mime)) {
    throw new ClientSlipImageError(
      'UNSUPPORTED_IMAGE_TYPE',
      'Unsupported image type. Please upload a PNG, JPG, or WebP screenshot.'
    );
  }

  if (file.size > MAX_HARD_FILE_BYTES) {
    throw new ClientSlipImageError(
      'IMAGE_TOO_LARGE',
      'This image is too large (max 2.5 MB). Crop or pick a smaller screenshot, or paste the legs instead.'
    );
  }

  const img = await loadImageFromBlob(file);
  const origW = img.naturalWidth || img.width || 1280;
  const origH = img.naturalHeight || img.height || 1600;

  const widthScale = Math.min(1, MAX_UPLOAD_WIDTH_PX / Math.max(1, origW));
  const maxHeightScale = origH * widthScale > MAX_CANVAS_HEIGHT_PX ? MAX_CANVAS_HEIGHT_PX / origH : 1;
  const baseScale = Math.min(widthScale, maxHeightScale);

  const widthCandidates = [1, 0.85, 0.72];
  const qualityCandidates = [PRIMARY_JPEG_QUALITY, 0.72, 0.62];

  for (const wFactor of widthCandidates) {
    const scale = baseScale * wFactor;
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new ClientSlipImageError(
        'IMAGE_DECODE_ERROR',
        'Something went wrong preparing the image. Try again, or paste the legs.'
      );
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    for (const q of qualityCandidates) {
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

  throw new ClientSlipImageError(
    'IMAGE_TOO_LARGE',
    'This image is too large (max 1.5 MB). Crop or pick a smaller screenshot, or paste the legs instead.'
  );
}
