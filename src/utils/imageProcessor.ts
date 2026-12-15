import { MediaAsset } from '../types/catalog';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface ProcessedImageResult {
  asset: MediaAsset;
  width: number;
  height: number;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function toWebpFileName(originalName: string): string {
  const base = originalName.replace(/\.[^/.]+$/, '').toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
  return `${base || 'media-asset'}.webp`;
}

export async function processImageFileToWebP(
  file: File,
  quality = 0.86,
  maxWidth = 1920,
): Promise<ProcessedImageResult> {
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('Unsupported format. Please upload JPG, PNG, or WebP.');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File exceeds the 10 MB upload limit.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    image.src = dataUrl;
  });

  let targetWidth = img.naturalWidth || 1280;
  let targetHeight = img.naturalHeight || 720;

  if (targetWidth > maxWidth) {
    const scale = maxWidth / targetWidth;
    targetWidth = Math.round(targetWidth * scale);
    targetHeight = Math.round(targetHeight * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      asset: {
        url: dataUrl,
        fileName: toWebpFileName(file.name),
        dimensions: `${targetWidth}×${targetHeight}`,
        sizeLabel: formatFileSize(file.size),
      },
      width: targetWidth,
      height: targetHeight,
    };
  }

  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
  const webpUrl = canvas.toDataURL('image/webp', quality);
  const estimatedBytes = Math.round(((webpUrl.length - 'data:image/webp;base64,'.length) * 3) / 4);

  return {
    asset: {
      url: webpUrl,
      fileName: toWebpFileName(file.name),
      dimensions: `${targetWidth}×${targetHeight}`,
      sizeLabel: formatFileSize(Math.max(estimatedBytes, 1024)),
    },
    width: targetWidth,
    height: targetHeight,
  };
}
