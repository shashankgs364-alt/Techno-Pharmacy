export const MAX_PRESCRIPTION_DATA_URL_BYTES = 250 * 1024;
export const PRESCRIPTION_MAX_WIDTH = 900;
export const PRESCRIPTION_JPEG_QUALITY = 0.7;

const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const SUPPORTED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export interface CompressedPrescriptionResult {
  dataUrl: string;
  bytes: number;
  width: number;
  height: number;
}

export function isSupportedPrescriptionImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  if (mime) {
    return SUPPORTED_IMAGE_MIME_TYPES.has(mime);
  }
  const ext = file.name.split('.').pop()?.toLowerCase().trim() || '';
  return SUPPORTED_IMAGE_EXTENSIONS.has(ext);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new Error('Selected image has invalid dimensions.'));
      }
    };
    img.onerror = () =>
      reject(new Error('Unable to decode the selected image. Please choose a valid JPG, PNG, or WebP photo.'));
    img.src = src;
  });
}

function renderScaledJpegDataUrl(
  img: HTMLImageElement,
  width: number,
  height: number,
  quality: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser image compression is unavailable.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function compressPrescriptionImage(
  file: File
): Promise<CompressedPrescriptionResult> {
  if (!isSupportedPrescriptionImageFile(file)) {
    throw new Error(
      'Unsupported file format. Please upload a JPG, PNG, or WebP prescription image.'
    );
  }

  let objectUrl: string | null = null;
  let img: HTMLImageElement;

  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(file);
      try {
        img = await loadHtmlImage(objectUrl);
      } catch {
        const rawUrl = await readFileAsDataUrl(file);
        img = await loadHtmlImage(rawUrl);
      }
    } else {
      const rawUrl = await readFileAsDataUrl(file);
      img = await loadHtmlImage(rawUrl);
    }

    const initialScale =
      img.naturalWidth > PRESCRIPTION_MAX_WIDTH
        ? PRESCRIPTION_MAX_WIDTH / img.naturalWidth
        : 1;
    let targetWidth = Math.max(1, Math.round(img.naturalWidth * initialScale));
    let targetHeight = Math.max(1, Math.round(img.naturalHeight * initialScale));

    // Start with the requested 900px max width and 0.7 JPEG quality
    let dataUrl = renderScaledJpegDataUrl(
      img,
      targetWidth,
      targetHeight,
      PRESCRIPTION_JPEG_QUALITY
    );

    // Guarantee output always stays strictly under 250 KB even for dense camera photos
    const fallbackQualities = [0.6, 0.5, 0.4];
    for (const q of fallbackQualities) {
      if (dataUrl.length < MAX_PRESCRIPTION_DATA_URL_BYTES) break;
      dataUrl = renderScaledJpegDataUrl(img, targetWidth, targetHeight, q);
    }

    while (dataUrl.length >= MAX_PRESCRIPTION_DATA_URL_BYTES && targetWidth > 360) {
      targetWidth = Math.max(360, Math.round(targetWidth * 0.78));
      targetHeight = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * targetWidth));
      dataUrl = renderScaledJpegDataUrl(img, targetWidth, targetHeight, 0.55);
    }

    if (
      !dataUrl.startsWith('data:image/jpeg;base64,') ||
      dataUrl.length >= MAX_PRESCRIPTION_DATA_URL_BYTES
    ) {
      throw new Error(
        'Compressed prescription image is still too large. Please take a closer or clearer photo.'
      );
    }

    return {
      dataUrl,
      bytes: dataUrl.length,
      width: targetWidth,
      height: targetHeight,
    };
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
