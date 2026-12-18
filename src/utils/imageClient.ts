import type { ChatImage, PendingImage } from '../types';

export const ACCEPTED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

const ACCEPTED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const rawBase64Cache = new Map<string, string>();

export function stripDataUriPrefix(dataUriOrBase64: string): string {
  return dataUriOrBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
}

export function isSupportedImageFile(file: File): boolean {
  if (file.type && ACCEPTED_IMAGE_MIMES.has(file.type.toLowerCase())) {
    return true;
  }
  const lower = file.name.toLowerCase();
  return ACCEPTED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image data.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(blob);
  });
}

export async function fileToPendingImage(
  file: File,
  id: string
): Promise<PendingImage> {
  const dataUrl = await readBlobAsDataUrl(file);
  const rawBase64 = stripDataUriPrefix(dataUrl);
  const filename =
    file.name && file.name !== 'image.png'
      ? file.name
      : `screenshot-${Date.now()}.png`;

  return {
    id,
    filename,
    mimeType: file.type || 'image/png',
    previewUrl: dataUrl,
    rawBase64,
  };
}

export async function uploadChatImage({
  chatId,
  pendingImage,
}: {
  chatId: string;
  pendingImage: PendingImage;
}): Promise<ChatImage> {
  const response = await fetch('/api/images/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chatId,
      filename: pendingImage.filename,
      mimeType: pendingImage.mimeType,
      contentBase64: pendingImage.rawBase64,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    image?: ChatImage;
    error?: string;
  };

  if (!response.ok || !payload.image) {
    throw new Error(
      payload.error || `Failed to save image "${pendingImage.filename}".`
    );
  }

  rawBase64Cache.set(payload.image.url, pendingImage.rawBase64);
  return payload.image;
}

export async function fetchImageAsRawBase64(url: string): Promise<string | null> {
  const cached = rawBase64Cache.get(url);
  if (cached) return cached;

  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    const dataUrl = await readBlobAsDataUrl(blob);
    const raw = stripDataUriPrefix(dataUrl);
    rawBase64Cache.set(url, raw);
    return raw;
  } catch {
    return null;
  }
}
