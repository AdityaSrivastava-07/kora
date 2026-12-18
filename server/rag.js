import crypto from 'node:crypto';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';
import { blobToFloatArray, floatArrayToBlob, sanitizeFtsQuery } from './db.js';

const EMBED_MODEL = 'nomic-embed-text';
const CHUNK_SIZE = 800;
const CHUNK_OVERLAP = 150;
const EMBED_BATCH_SIZE = 16;

export class RagError extends Error {
  constructor(message, statusCode = 500, code = 'RAG_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function extractSections(filename, buffer) {
  const ext = path.extname(filename).toLowerCase();

  if (ext === '.pdf') {
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      if (Array.isArray(result.pages) && result.pages.length > 0) {
        return result.pages
          .map((page) => ({
            section: `Page ${page.num}`,
            text: (page.text || '').replace(/\r\n/g, '\n').trim(),
          }))
          .filter((p) => p.text.length > 0);
      }
      const fallback = (result.text || '').replace(/\r\n/g, '\n').trim();
      return fallback ? [{ section: 'Page 1', text: fallback }] : [];
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  const text = buffer.toString('utf8').replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  return [{ section: null, text }];
}

function computeLineRange(fullText, startIdx, endIdx) {
  const startLine = fullText.slice(0, startIdx).split('\n').length;
  const endLine = fullText.slice(0, endIdx).split('\n').length;
  return startLine === endLine ? `Line ${startLine}` : `Lines ${startLine}–${endLine}`;
}

function chunkTextWithOverlap(text, fixedSection, chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
  const chunks = [];
  const length = text.length;
  let start = 0;
  let sectionIndex = 1;

  while (start < length) {
    let end = Math.min(start + chunkSize, length);

    if (end < length) {
      const minSnap = start + Math.floor(chunkSize * 0.6);
      const newlineBreak = text.lastIndexOf('\n', end);
      const spaceBreak = text.lastIndexOf(' ', end);
      if (newlineBreak >= minSnap) {
        end = newlineBreak;
      } else if (spaceBreak >= minSnap) {
        end = spaceBreak;
      }
    }

    const slice = text.slice(start, end).trim();
    if (slice.length > 0) {
      const section =
        fixedSection ||
        (text.includes('\n') ? computeLineRange(text, start, end) : `Section ${sectionIndex}`);
      chunks.push({ section, text: slice });
      sectionIndex += 1;
    }

    if (end >= length) break;
    const nextStart = Math.max(end - overlap, start + 1);
    start = nextStart;
  }

  return chunks;
}

async function embedBatch(inputs, ollamaHost) {
  let response;
  try {
    response = await fetch(`${ollamaHost}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: EMBED_MODEL,
        input: inputs,
      }),
    });
  } catch {
    throw new RagError(
      `Cannot connect to local Ollama server at ${ollamaHost}. Make sure Ollama is running.`,
      502,
      'OLLAMA_UNREACHABLE'
    );
  }

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const rawMsg = String(payload.error || `Ollama embed failed (HTTP ${response.status})`);
    const lower = rawMsg.toLowerCase();
    if (
      response.status === 404 ||
      lower.includes('not found') ||
      lower.includes('pull')
    ) {
      throw new RagError(
        'Run `ollama pull nomic-embed-text` in Terminal to enable offline document chat.',
        422,
        'EMBED_MODEL_MISSING'
      );
    }
    throw new RagError(rawMsg, 502, 'OLLAMA_EMBED_ERROR');
  }

  if (!Array.isArray(payload.embeddings) || payload.embeddings.length !== inputs.length) {
    throw new RagError(
      'Ollama returned an unexpected embedding payload.',
      502,
      'OLLAMA_EMBED_ERROR'
    );
  }

  return payload.embeddings;
}

async function embedAllTexts(inputs, ollamaHost) {
  const allEmbeddings = [];
  for (let i = 0; i < inputs.length; i += EMBED_BATCH_SIZE) {
    const batch = inputs.slice(i, i + EMBED_BATCH_SIZE);
    const embeddings = await embedBatch(batch, ollamaHost);
    allEmbeddings.push(...embeddings);
  }
  return allEmbeddings;
}

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function uploadDocument({
  dbHandle,
  ollamaHost,
  chatId,
  filename,
  mimeType = 'application/octet-stream',
  buffer,
}) {
  if (!chatId || !filename || !buffer) {
    throw new RagError('Missing chatId, filename, or file content.', 400, 'BAD_REQUEST');
  }

  let sections;
  try {
    sections = await extractSections(filename, buffer);
  } catch (err) {
    throw new RagError(
      `Failed to read "${filename}": ${err instanceof Error ? err.message : String(err)}`,
      400,
      'PARSE_ERROR'
    );
  }

  const rawChunks = sections.flatMap((sec) => chunkTextWithOverlap(sec.text, sec.section));
  if (rawChunks.length === 0) {
    throw new RagError(
      `No readable text could be extracted from "${filename}".`,
      400,
      'EMPTY_DOCUMENT'
    );
  }

  const inputs = rawChunks.map((c) => `search_document: ${c.text}`);
  const embeddings = await embedAllTexts(inputs, ollamaHost);

  const docId = crypto.randomUUID();
  const now = Date.now();
  const { db, vecEnabled, embeddingDim } = dbHandle;

  const tx = db.transaction(() => {
    // Ensure chat row exists so foreign key constraint on rag_documents is satisfied
    db.prepare(
      'INSERT OR IGNORE INTO chats (id, title, title_customized, model, created_at, updated_at) VALUES (?, ?, 0, NULL, ?, ?)'
    ).run(chatId, filename, now, now);

    db.prepare(
      'INSERT INTO rag_documents (id, chat_id, filename, mime_type, chunk_count, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(docId, chatId, filename, mimeType, rawChunks.length, now);

    const insertChunk = db.prepare(
      'INSERT INTO rag_chunks (doc_id, chat_id, filename, page_or_section, content, embedding_blob) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const insertVec = vecEnabled
      ? db.prepare('INSERT INTO vec_rag_chunks (chunk_id, embedding) VALUES (?, ?)')
      : null;

    for (let i = 0; i < rawChunks.length; i += 1) {
      const chunk = rawChunks[i];
      const emb = embeddings[i];
      const blob = floatArrayToBlob(emb);
      const info = insertChunk.run(
        docId,
        chatId,
        filename,
        chunk.section,
        chunk.text,
        blob
      );

      if (insertVec && Array.isArray(emb) && emb.length === embeddingDim) {
        insertVec.run(BigInt(info.lastInsertRowid), new Float32Array(emb));
      }
    }
  });

  tx();

  return {
    fileId: docId,
    filename,
    mimeType,
    size: buffer.length,
    chunkCount: rawChunks.length,
    createdAt: now,
  };
}

function sanitizeRagFtsQuery(rawQuery) {
  const tokens = String(rawQuery || '')
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-zA-Z0-9_.-]/g, '').trim())
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) return sanitizeFtsQuery(rawQuery);
  return tokens.map((t) => `"${t}"`).join(' OR ');
}

export async function queryChatDocuments({
  dbHandle,
  ollamaHost,
  chatId,
  query,
  topK = 5,
}) {
  if (!chatId || !query || !query.trim()) {
    return [];
  }

  const { db, vecEnabled, embeddingDim } = dbHandle;
  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM rag_chunks WHERE chat_id = ?')
    .get(chatId);
  if (!countRow || countRow.cnt === 0) {
    return [];
  }

  // 1. Keyword search via FTS5 (BM25)
  const ftsRankMap = new Map();
  const safeFts = sanitizeRagFtsQuery(query);
  if (safeFts) {
    try {
      const ftsRows = db
        .prepare(`
          SELECT rc.id AS id, bm25(rag_chunks_fts) AS rank
          FROM rag_chunks_fts
          JOIN rag_chunks rc ON rc.id = rag_chunks_fts.rowid
          WHERE rag_chunks_fts MATCH ? AND rc.chat_id = ?
          ORDER BY rank ASC
          LIMIT 15
        `)
        .all(safeFts, chatId);

      ftsRows.forEach((row, idx) => {
        ftsRankMap.set(Number(row.id), idx + 1);
      });
    } catch {
      // Ignore malformed FTS edge cases gracefully
    }
  }

  // 2. Vector search via sqlite-vec (with BLOB cosine fallback)
  const vecRankMap = new Map();
  const [queryEmbedding] = await embedAllTexts(
    [`search_query: ${query.trim()}`],
    ollamaHost
  );

  if (vecEnabled && Array.isArray(queryEmbedding) && queryEmbedding.length === embeddingDim) {
    try {
      const vecRows = db
        .prepare(`
          SELECT v.chunk_id AS id, v.distance
          FROM vec_rag_chunks v
          WHERE v.embedding MATCH ? AND k = 15
            AND v.chunk_id IN (SELECT id FROM rag_chunks WHERE chat_id = ?)
          ORDER BY v.distance ASC
        `)
        .all(new Float32Array(queryEmbedding), chatId);

      vecRows.forEach((row, idx) => {
        vecRankMap.set(Number(row.id), idx + 1);
      });
    } catch {
      // Fallback to JS cosine if vec0 query fails for any reason
      vecRankMap.clear();
    }
  }

  if (vecRankMap.size === 0) {
    const allChunks = db
      .prepare('SELECT id, embedding_blob FROM rag_chunks WHERE chat_id = ?')
      .all(chatId);
    const scored = allChunks
      .map((row) => ({
        id: Number(row.id),
        sim: cosineSimilarity(queryEmbedding, blobToFloatArray(row.embedding_blob)),
      }))
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 15);

    scored.forEach((row, idx) => {
      vecRankMap.set(row.id, idx + 1);
    });
  }

  // 3. Reciprocal Rank Fusion (RRF)
  const candidateIds = new Set([...ftsRankMap.keys(), ...vecRankMap.keys()]);
  if (candidateIds.size === 0) return [];

  const fused = Array.from(candidateIds).map((id) => {
    const ftsRank = ftsRankMap.get(id);
    const vecRank = vecRankMap.get(id);
    const ftsScore = ftsRank ? 1 / (60 + ftsRank) : 0;
    const vecScore = vecRank ? 1 / (60 + vecRank) : 0;
    const matchType =
      ftsRank && vecRank ? 'hybrid' : ftsRank ? 'keyword' : 'vector';
    return {
      id,
      score: ftsScore + vecScore,
      matchType,
    };
  });

  fused.sort((a, b) => b.score - a.score);
  const top = fused.slice(0, topK);

  const getChunk = db.prepare(
    'SELECT id, doc_id, filename, page_or_section, content FROM rag_chunks WHERE id = ?'
  );

  const results = [];
  for (const item of top) {
    const row = getChunk.get(item.id);
    if (!row) continue;
    results.push({
      id: String(row.id),
      fileId: row.doc_id,
      filename: row.filename,
      section: row.page_or_section || 'Section',
      text: row.content,
      score: item.score,
      matchType: item.matchType,
    });
  }
  return results;
}

export function deleteChatDocument({ dbHandle, chatId, fileId }) {
  if (!chatId) {
    throw new RagError('Missing chatId.', 400, 'BAD_REQUEST');
  }

  const { db, vecEnabled } = dbHandle;

  const tx = db.transaction(() => {
    if (!fileId) {
      if (vecEnabled) {
        db.prepare(
          'DELETE FROM vec_rag_chunks WHERE chunk_id IN (SELECT id FROM rag_chunks WHERE chat_id = ?)'
        ).run(chatId);
      }
      db.prepare('DELETE FROM rag_documents WHERE chat_id = ?').run(chatId);

      // Clean up empty draft chat row if no messages exist
      const msgCount = db
        .prepare('SELECT COUNT(*) AS cnt FROM messages WHERE chat_id = ?')
        .get(chatId)?.cnt;
      if (msgCount === 0) {
        db.prepare('DELETE FROM chats WHERE id = ?').run(chatId);
      }
      return { deletedAll: true };
    }

    if (vecEnabled) {
      db.prepare(
        'DELETE FROM vec_rag_chunks WHERE chunk_id IN (SELECT id FROM rag_chunks WHERE doc_id = ? AND chat_id = ?)'
      ).run(fileId, chatId);
    }
    db.prepare('DELETE FROM rag_documents WHERE id = ? AND chat_id = ?').run(
      fileId,
      chatId
    );
    return { deletedFileId: fileId };
  });

  return tx();
}

export function listChatDocuments({ dbHandle, chatId }) {
  if (!chatId) return [];
  const { db } = dbHandle;
  return db
    .prepare(
      'SELECT id AS fileId, filename, mime_type AS mimeType, chunk_count AS chunkCount, created_at AS createdAt FROM rag_documents WHERE chat_id = ? ORDER BY created_at ASC'
    )
    .all(chatId);
}
