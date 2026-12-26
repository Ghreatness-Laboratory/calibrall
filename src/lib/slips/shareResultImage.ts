export interface GeneratedShareResultImage {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  filename: string;
}

export async function generateShareResultPng(input: {
  title?: string;
  subtitle?: string;
  lines?: string[];
  [key: string]: any;
}): Promise<GeneratedShareResultImage> {
  const width = 1080;
  const height = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0A0E0D';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#A6E04A';
    ctx.font = 'bold 48px system-ui, sans-serif';
    ctx.fillText(input.title || 'Calibrall Slip Summary', 72, 120);
    ctx.fillStyle = '#EEF2F0';
    ctx.font = '28px system-ui, sans-serif';
    ctx.fillText(input.subtitle || '', 72, 180);
    const lines = Array.isArray(input.lines) ? input.lines.slice(0, 14) : [];
    ctx.font = '24px system-ui, sans-serif';
    ctx.fillStyle = '#9AA7A1';
    lines.forEach((line, idx) => {
      ctx.fillText(String(line).slice(0, 72), 72, 260 + idx * 48);
    });
  }
  const blob: Blob = await new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b || new Blob([], { type: 'image/png' })), 'image/png');
  });
  return {
    blob,
    url: URL.createObjectURL(blob),
    width,
    height,
    filename: 'calibrall-slip-result.png',
  };
}
