import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MIME_TO_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
};

const EXT_TO_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function sanitizeSegment(value) {
  return String(value || '').replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function stripBase64Prefix(dataOrBase64) {
  return String(dataOrBase64 || '').replace(
    /^data:image\/[a-zA-Z0-9+.-]+;base64,/,
    ''
  );
}

export function saveChatImage({
  imagesRootDir,
  chatId,
  filename = 'image.png',
  mimeType = 'image/png',
  base64Data,
}) {
  const safeChatId = sanitizeSegment(chatId || 'default');
  const rawBase64 = stripBase64Prefix(base64Data);
  const buffer = Buffer.from(rawBase64, 'base64');

  if (buffer.length === 0) {
    throw new Error('Image payload is empty.');
  }

  const extFromName = path.extname(filename).toLowerCase();
  const ext =
    MIME_TO_EXT[mimeType.toLowerCase()] ||
    (EXT_TO_MIME[extFromName] ? extFromName : '.png');
  const resolvedMime = EXT_TO_MIME[ext] || 'image/png';

  const imageId = crypto.randomUUID();
  const storedName = `${imageId}${ext}`;
  const chatDir = path.join(imagesRootDir, safeChatId);

  fs.mkdirSync(chatDir, { recursive: true });
  fs.writeFileSync(path.join(chatDir, storedName), buffer);

  return {
    id: imageId,
    filename,
    mimeType: resolvedMime,
    size: buffer.length,
    url: `/api/images/${encodeURIComponent(safeChatId)}/${encodeURIComponent(storedName)}`,
  };
}

export function resolveChatImageFile({ imagesRootDir, safeChatId, storedName }) {
  const cleanChatId = sanitizeSegment(safeChatId);
  const cleanName = sanitizeSegment(storedName);
  const filePath = path.join(imagesRootDir, cleanChatId, cleanName);

  if (!filePath.startsWith(imagesRootDir) || !fs.existsSync(filePath)) {
    return null;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mimeType = EXT_TO_MIME[ext] || 'application/octet-stream';
  return { filePath, mimeType };
}

export function deleteChatImages({ imagesRootDir, chatId, storedName }) {
  if (!chatId) return;
  const safeChatId = sanitizeSegment(chatId);
  const chatDir = path.join(imagesRootDir, safeChatId);
  if (!fs.existsSync(chatDir)) return;

  if (storedName) {
    const cleanName = sanitizeSegment(storedName);
    const target = path.join(chatDir, cleanName);
    if (target.startsWith(chatDir) && fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
    return;
  }

  fs.rmSync(chatDir, { recursive: true, force: true });
}
