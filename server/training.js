import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const JSONL_FILENAME = 'training_data.jsonl';
const INDEX_FILENAME = 'training_index.json';

function getPaths(dataDir) {
  return {
    jsonlPath: path.join(dataDir, JSONL_FILENAME),
    indexPath: path.join(dataDir, INDEX_FILENAME),
  };
}

function sanitizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(
      (m) =>
        m &&
        (m.role === 'system' || m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0
    )
    .map((m) => ({
      role: m.role,
      content: m.content,
    }));
}

function loadIndex(dataDir) {
  const { indexPath } = getPaths(dataDir);
  if (!fs.existsSync(indexPath)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(indexPath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStore(dataDir, entries) {
  fs.mkdirSync(dataDir, { recursive: true });
  const { jsonlPath, indexPath } = getPaths(dataDir);

  const jsonlLines = entries.map((entry) =>
    JSON.stringify({ messages: entry.messages })
  );
  const jsonlContent = jsonlLines.length > 0 ? `${jsonlLines.join('\n')}\n` : '';

  fs.writeFileSync(jsonlPath, jsonlContent, 'utf8');
  fs.writeFileSync(indexPath, JSON.stringify(entries, null, 2), 'utf8');
}

export function saveTrainingExample({ dataDir, messageId, model, messages }) {
  if (!messageId || typeof messageId !== 'string') {
    throw new Error('Missing messageId.');
  }

  const cleanMessages = sanitizeMessages(messages);
  if (cleanMessages.length < 2) {
    throw new Error('A training example must include at least a user and assistant message.');
  }

  const entries = loadIndex(dataDir);
  const existing = entries.find((e) => e.messageId === messageId);
  if (existing) {
    return { saved: true, alreadyExists: true, count: entries.length, entry: existing };
  }

  const newEntry = {
    messageId,
    createdAt: Date.now(),
    model: typeof model === 'string' && model ? model : 'unknown',
    messages: cleanMessages,
  };

  const updated = [...entries, newEntry];
  writeStore(dataDir, updated);

  return { saved: true, alreadyExists: false, count: updated.length, entry: newEntry };
}

export function removeTrainingExample({ dataDir, messageId }) {
  if (!messageId || typeof messageId !== 'string') {
    throw new Error('Missing messageId.');
  }

  const entries = loadIndex(dataDir);
  const filtered = entries.filter((e) => e.messageId !== messageId);
  const removed = filtered.length !== entries.length;

  if (removed) {
    writeStore(dataDir, filtered);
  }

  return { removed, count: filtered.length };
}

export function listTrainingExamples({ dataDir }) {
  const entries = loadIndex(dataDir);
  return {
    items: entries,
    count: entries.length,
  };
}

export function getTrainingJsonlBuffer({ dataDir }) {
  const { jsonlPath } = getPaths(dataDir);
  if (!fs.existsSync(jsonlPath)) {
    return Buffer.alloc(0);
  }
  return fs.readFileSync(jsonlPath);
}

function shuffleCopy(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.isBuffer(file.data)
      ? file.data
      : Buffer.from(file.data, 'utf8');
    const crc = zlib.crc32(dataBuf) >>> 0;
    const size = dataBuf.length;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, endRecord]);
}

export function exportTrainingSplitZip({ dataDir }) {
  const entries = loadIndex(dataDir);
  const shuffled = shuffleCopy(entries);

  let validCount = 0;
  if (shuffled.length >= 2) {
    validCount = Math.max(1, Math.round(shuffled.length * 0.1));
  }
  const trainCount = shuffled.length - validCount;

  const trainEntries = shuffled.slice(0, trainCount);
  const validEntries = shuffled.slice(trainCount);

  const toJsonl = (list) =>
    list.length > 0
      ? `${list.map((e) => JSON.stringify({ messages: e.messages })).join('\n')}\n`
      : '';

  const zipBuffer = createZipBuffer([
    { name: 'train.jsonl', data: toJsonl(trainEntries) },
    { name: 'valid.jsonl', data: toJsonl(validEntries) },
  ]);

  return {
    zipBuffer,
    total: shuffled.length,
    trainCount: trainEntries.length,
    validCount: validEntries.length,
  };
}
