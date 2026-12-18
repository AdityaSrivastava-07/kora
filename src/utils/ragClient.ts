import type { RagSource } from '../types';

export const ACCEPTED_EXTENSIONS = [
  '.pdf',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.html',
  '.css',
];

export const ACCEPTED_FILE_INPUT = [
  ...ACCEPTED_EXTENSIONS,
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
].join(',');

export class RagClientError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export function isSupportedRagFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function uploadRagFile({
  chatId,
  file,
}: {
  chatId: string;
  file: File;
}): Promise<{
  fileId: string;
  filename: string;
  size: number;
  chunkCount: number;
}> {
  const buffer = await file.arrayBuffer();
  const contentBase64 = arrayBufferToBase64(buffer);

  const response = await fetch('/api/rag/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chatId,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      contentBase64,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    file?: {
      fileId: string;
      filename: string;
      size: number;
      chunkCount: number;
    };
    error?: string;
    code?: string;
  };

  if (!response.ok || !payload.file) {
    throw new RagClientError(
      payload.error || `Failed to index "${file.name}".`,
      payload.code
    );
  }

  return payload.file;
}

export async function queryRagSources({
  chatId,
  query,
  topK = 5,
}: {
  chatId: string;
  query: string;
  topK?: number;
}): Promise<RagSource[]> {
  const response = await fetch('/api/rag/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chatId, query, topK }),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    throw new RagClientError(
      payload.error || 'Failed to retrieve document context.',
      payload.code
    );
  }

  const payload = (await response.json()) as { sources?: RagSource[] };
  return payload.sources ?? [];
}

export async function deleteRagFile({
  chatId,
  fileId,
}: {
  chatId: string;
  fileId?: string;
}): Promise<void> {
  await fetch('/api/rag/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chatId, ...(fileId ? { fileId } : {}) }),
  }).catch(() => {
    // Ignore cleanup errors on delete
  });
}

export function buildRagContextInstruction(sources: RagSource[]): string {
  const formatted = sources
    .map(
      (s, i) =>
        `[${i + 1}] File: ${s.filename} (${s.section})\n${s.text}`
    )
    .join('\n\n---\n\n');

  return [
    'Use the following retrieved excerpts from the user\'s attached local documents to answer the user\'s question.',
    'Cite the source filename (for example, `report.pdf`) whenever referencing facts from these excerpts.',
    'If the answer is not present in the attached document excerpts, say so honestly instead of guessing.',
    '',
    'Attached Document Excerpts:',
    formatted,
  ].join('\n');
}
