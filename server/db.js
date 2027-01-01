import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';

const SCHEMA_VERSION = '1';
const DEFAULT_EMBEDDING_MODEL = 'nomic-embed-text';
const DEFAULT_EMBEDDING_DIM = 768;

const DEFAULT_SETTINGS_MAP = {
  systemPrompt:
    "You are Kora, a sharp, helpful, and private AI assistant running 100% locally on the user's device. Be clear, direct, and concise. Never refer to yourself as Qwen, OpenAI, or any cloud provider—always identify as Kora.",
  temperature: 0.7,
  autoGenerateTitles: true,
  theme: 'dark',
  thinkingMode: 'fast',
  selectedModel: 'qwen2.5:7b',
  autoMemoryEnabled: true,
  toolsCalculatorEnabled: true,
  toolsDatetimeEnabled: true,
  toolsNotesEnabled: false,
  notesFolderPath: '',
  toolsCalendarEnabled: false,
  toolsWebSearchEnabled: false,
  searxngUrl: process.env.SEARXNG_URL || 'http://localhost:8080',
  voiceSttModelPath: '~/.kora/models/ggml-base.en.bin',
  voiceAutoSend: false,
  voiceTtsEngine: 'macos',
  voiceTtsVoice: '',
  voiceTtsSpeed: 1.0,
  voiceAutoRead: false,
  imageProvider: 'local-mflux',
  imageModel: 'mflux-community/flux2-klein-4b-mflux-q4',
  imageBaseModel: 'flux2-klein-4b',
  imageQuantize: 4,
  imageQualityPreset: 'balanced',
  imageAspectRatio: '1:1',
  imageSteps: 4,
  imageSeed: null,
  imageLowRam: true,
  imageVaeTileSize: null,
  imageMlxCacheLimitGb: 8,
  imageSmallTextEncoder: true,
  imageSmallDecoder: true,
  imageNoExif: true,
  imageEnhancePrompt: false,
  imageDisableHfXet: false,
  geminiApiKey: '',
  geminiImageSize: '1K',
  setupWizardDismissed: false,
  autoCheckUpdates: false,
};

const VALID_MEMORY_CATEGORIES = new Set(['project', 'stack', 'preference', 'general']);

export function sanitizeFtsQuery(rawQuery) {
  const tokens = String(rawQuery || '')
    .trim()
    .split(/\s+/)
    .map((token) => token.replace(/["\x00-\x1f]/g, '').trim())
    .filter(Boolean);

  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"`).join(' ');
}

export function floatArrayToBlob(arr) {
  const f32 = new Float32Array(arr);
  return Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
}

export function blobToFloatArray(buf) {
  if (!buf || buf.byteLength === 0) return [];
  const aligned = new Float32Array(
    buf.buffer,
    buf.byteOffset,
    Math.floor(buf.byteLength / 4)
  );
  return Array.from(aligned);
}

export function normalizeCategory(category) {
  const lower = String(category || 'general').toLowerCase().trim();
  return VALID_MEMORY_CATEGORIES.has(lower) ? lower : 'general';
}

export function initDatabase({
  dataDir,
  embeddingModel = DEFAULT_EMBEDDING_MODEL,
  embeddingDim = DEFAULT_EMBEDDING_DIM,
}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'kora.db');

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  let vecEnabled = false;
  try {
    sqliteVec.load(db);
    vecEnabled = true;
  } catch (err) {
    console.warn(
      '[kora-db] sqlite-vec native extension failed to load; falling back to JS cosine similarity over BLOB embeddings:',
      err instanceof Error ? err.message : String(err)
    );
  }

  const initTx = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chats (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        title_customized INTEGER NOT NULL DEFAULT 0,
        model TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        thinking TEXT,
        images_json TEXT,
        sources_json TEXT,
        tool_calls_json TEXT,
        model TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_messages_chat_created
        ON messages(chat_id, created_at);

      CREATE VIRTUAL TABLE IF NOT EXISTS chats_fts USING fts5(
        title,
        content='chats',
        content_rowid='rowid',
        tokenize='porter unicode61'
      );

      CREATE TRIGGER IF NOT EXISTS chats_ai AFTER INSERT ON chats BEGIN
        INSERT INTO chats_fts(rowid, title) VALUES (new.rowid, new.title);
      END;

      CREATE TRIGGER IF NOT EXISTS chats_ad AFTER DELETE ON chats BEGIN
        INSERT INTO chats_fts(chats_fts, rowid, title) VALUES ('delete', old.rowid, old.title);
      END;

      CREATE TRIGGER IF NOT EXISTS chats_au AFTER UPDATE OF title ON chats BEGIN
        INSERT INTO chats_fts(chats_fts, rowid, title) VALUES ('delete', old.rowid, old.title);
        INSERT INTO chats_fts(rowid, title) VALUES (new.rowid, new.title);
      END;

      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        content,
        content='messages',
        content_rowid='rowid',
        tokenize='porter unicode61'
      );

      CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
      END;

      CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
      END;

      CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF content ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
        INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
      END;

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        source_chat_id TEXT REFERENCES chats(id) ON DELETE SET NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mcp_servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        transport TEXT NOT NULL,
        command TEXT,
        args_json TEXT,
        env_json TEXT,
        url TEXT,
        enabled INTEGER NOT NULL DEFAULT 0,
        ask_before_running INTEGER NOT NULL DEFAULT 0,
        ask_tools_json TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rag_documents (
        id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        mime_type TEXT,
        chunk_count INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_rag_documents_chat
        ON rag_documents(chat_id);

      CREATE TABLE IF NOT EXISTS rag_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doc_id TEXT NOT NULL REFERENCES rag_documents(id) ON DELETE CASCADE,
        chat_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        page_or_section TEXT,
        content TEXT NOT NULL,
        embedding_blob BLOB
      );

      CREATE INDEX IF NOT EXISTS idx_rag_chunks_chat
        ON rag_chunks(chat_id);

      CREATE INDEX IF NOT EXISTS idx_rag_chunks_doc
        ON rag_chunks(doc_id);

      CREATE VIRTUAL TABLE IF NOT EXISTS rag_chunks_fts USING fts5(
        content,
        filename,
        content='rag_chunks',
        content_rowid='id',
        tokenize='porter unicode61'
      );

      CREATE TRIGGER IF NOT EXISTS rag_chunks_ai AFTER INSERT ON rag_chunks BEGIN
        INSERT INTO rag_chunks_fts(rowid, content, filename)
        VALUES (new.id, new.content, new.filename);
      END;

      CREATE TRIGGER IF NOT EXISTS rag_chunks_ad AFTER DELETE ON rag_chunks BEGIN
        INSERT INTO rag_chunks_fts(rag_chunks_fts, rowid, content, filename)
        VALUES ('delete', old.id, old.content, old.filename);
      END;
    `);

    if (vecEnabled) {
      db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS vec_rag_chunks USING vec0(
          chunk_id INTEGER PRIMARY KEY,
          embedding float[${Number(embeddingDim)}] distance_metric=cosine
        );
      `);
    }

    const getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
    const setMeta = db.prepare(
      'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)'
    );

    const storedModel = getMeta.get('embedding_model')?.value;
    const storedDim = getMeta.get('embedding_dim')?.value;

    if (storedModel && storedModel !== embeddingModel) {
      console.warn(
        `[kora-db] Warning: stored embedding_model="${storedModel}" differs from configured "${embeddingModel}".`
      );
    }
    if (storedDim && Number(storedDim) !== embeddingDim) {
      console.warn(
        `[kora-db] Warning: stored embedding_dim="${storedDim}" differs from configured "${embeddingDim}".`
      );
    }

    if (!getMeta.get('schema_version')) {
      setMeta.run('schema_version', SCHEMA_VERSION);
    }
    if (!storedModel) {
      setMeta.run('embedding_model', embeddingModel);
    }
    if (!storedDim) {
      setMeta.run('embedding_dim', String(embeddingDim));
    }

    const messageCols = db.prepare('PRAGMA table_info(messages)').all();
    if (!messageCols.some((col) => col.name === 'tool_calls_json')) {
      db.exec('ALTER TABLE messages ADD COLUMN tool_calls_json TEXT');
    }
    if (!messageCols.some((col) => col.name === 'generated_image_json')) {
      db.exec('ALTER TABLE messages ADD COLUMN generated_image_json TEXT');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS generated_images (
        id TEXT PRIMARY KEY,
        conversation_id TEXT REFERENCES chats(id) ON DELETE SET NULL,
        message_id TEXT,
        parent_image_id TEXT REFERENCES generated_images(id) ON DELETE SET NULL,
        prompt TEXT NOT NULL,
        enhanced_prompt TEXT,
        model TEXT NOT NULL,
        base_model TEXT,
        provider TEXT NOT NULL DEFAULT 'local-mflux',
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        steps INTEGER,
        seed INTEGER,
        file_path TEXT NOT NULL,
        reference_paths_json TEXT,
        duration_ms INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_generated_images_created
        ON generated_images(created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_generated_images_parent
        ON generated_images(parent_image_id);
    `);

    const mcpCols = db.prepare('PRAGMA table_info(mcp_servers)').all();
    if (!mcpCols.some((col) => col.name === 'ask_before_running')) {
      db.exec('ALTER TABLE mcp_servers ADD COLUMN ask_before_running INTEGER NOT NULL DEFAULT 0');
    }
    if (!mcpCols.some((col) => col.name === 'ask_tools_json')) {
      db.exec('ALTER TABLE mcp_servers ADD COLUMN ask_tools_json TEXT');
    }
  });

  initTx();

  // Helpers
  function parseJsonSafe(raw, fallback) {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function hydrateMessageRow(row) {
    const msg = {
      id: row.id,
      role: row.role,
      content: row.content,
      createdAt: row.created_at,
    };
    if (row.thinking) msg.thinking = row.thinking;
    if (row.images_json) {
      const imgs = parseJsonSafe(row.images_json, null);
      if (Array.isArray(imgs) && imgs.length > 0) msg.images = imgs;
    }
    if (row.sources_json) {
      const srcs = parseJsonSafe(row.sources_json, null);
      if (Array.isArray(srcs) && srcs.length > 0) msg.sources = srcs;
    }
    if (row.tool_calls_json) {
      const tcs = parseJsonSafe(row.tool_calls_json, null);
      if (Array.isArray(tcs) && tcs.length > 0) msg.toolCalls = tcs;
    }
    if (row.generated_image_json) {
      const genImg = parseJsonSafe(row.generated_image_json, null);
      if (genImg && typeof genImg === 'object') msg.generatedImage = genImg;
    }
    if (row.model) msg.model = row.model;
    return msg;
  }

  function hydrateChatAttachments(chatId) {
    const docs = db
      .prepare(
        'SELECT id, filename, mime_type, chunk_count, created_at FROM rag_documents WHERE chat_id = ? ORDER BY created_at ASC'
      )
      .all(chatId);
    return docs.map((d) => ({
      id: d.id,
      fileId: d.id,
      filename: d.filename,
      size: 0,
      chunkCount: d.chunk_count ?? 0,
      status: 'ready',
    }));
  }

  function listChats({ includeMessages = true, includeEmpty = false } = {}) {
    const sql = includeEmpty
      ? 'SELECT id, title, title_customized, model, created_at, updated_at FROM chats ORDER BY updated_at DESC'
      : 'SELECT id, title, title_customized, model, created_at, updated_at FROM chats WHERE EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = chats.id) ORDER BY updated_at DESC';
    const rows = db.prepare(sql).all();

    if (!includeMessages) {
      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        titleCustomized: Boolean(r.title_customized),
        model: r.model || 'qwen2.5:7b',
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        attachments: hydrateChatAttachments(r.id),
        messages: [],
      }));
    }

    const msgStmt = db.prepare(
      'SELECT id, chat_id, role, content, thinking, images_json, sources_json, tool_calls_json, generated_image_json, model, created_at FROM messages WHERE chat_id = ? ORDER BY created_at ASC'
    );

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      titleCustomized: Boolean(r.title_customized),
      model: r.model || 'qwen2.5:7b',
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      attachments: hydrateChatAttachments(r.id),
      messages: msgStmt.all(r.id).map(hydrateMessageRow),
    }));
  }

  function getChatById(chatId) {
    const row = db
      .prepare(
        'SELECT id, title, title_customized, model, created_at, updated_at FROM chats WHERE id = ?'
      )
      .get(chatId);
    if (!row) return null;

    const msgs = db
      .prepare(
        'SELECT id, chat_id, role, content, thinking, images_json, sources_json, tool_calls_json, generated_image_json, model, created_at FROM messages WHERE chat_id = ? ORDER BY created_at ASC'
      )
      .all(chatId)
      .map(hydrateMessageRow);

    return {
      id: row.id,
      title: row.title,
      titleCustomized: Boolean(row.title_customized),
      model: row.model || 'qwen2.5:7b',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      attachments: hydrateChatAttachments(row.id),
      messages: msgs,
    };
  }

  const insertChatStmt = db.prepare(`
    INSERT INTO chats (id, title, title_customized, model, created_at, updated_at)
    VALUES (@id, @title, @title_customized, @model, @created_at, @updated_at)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      title_customized = excluded.title_customized,
      model = COALESCE(excluded.model, chats.model),
      updated_at = excluded.updated_at
  `);

  const insertMessageStmt = db.prepare(`
    INSERT INTO messages (id, chat_id, role, content, thinking, images_json, sources_json, tool_calls_json, generated_image_json, model, created_at)
    VALUES (@id, @chat_id, @role, @content, @thinking, @images_json, @sources_json, @tool_calls_json, @generated_image_json, @model, @created_at)
    ON CONFLICT(id) DO UPDATE SET
      content = excluded.content,
      thinking = COALESCE(excluded.thinking, messages.thinking),
      images_json = COALESCE(excluded.images_json, messages.images_json),
      sources_json = COALESCE(excluded.sources_json, messages.sources_json),
      tool_calls_json = COALESCE(excluded.tool_calls_json, messages.tool_calls_json),
      generated_image_json = COALESCE(excluded.generated_image_json, messages.generated_image_json),
      model = COALESCE(excluded.model, messages.model)
  `);

  function createChat({ id, title, titleCustomized = false, model, createdAt, updatedAt, messages = [] }) {
    const now = Date.now();
    const chatId = id || crypto.randomUUID();
    const tx = db.transaction(() => {
      insertChatStmt.run({
        id: chatId,
        title: title || 'New chat',
        title_customized: titleCustomized ? 1 : 0,
        model: model || null,
        created_at: createdAt ?? now,
        updated_at: updatedAt ?? now,
      });

      for (const m of messages) {
        insertMessageStmt.run({
          id: m.id || crypto.randomUUID(),
          chat_id: chatId,
          role: m.role,
          content: m.content ?? '',
          thinking: m.thinking ?? null,
          images_json: m.images && m.images.length > 0 ? JSON.stringify(m.images) : null,
          sources_json: m.sources && m.sources.length > 0 ? JSON.stringify(m.sources) : null,
          tool_calls_json: m.toolCalls && m.toolCalls.length > 0 ? JSON.stringify(m.toolCalls) : null,
          generated_image_json: m.generatedImage ? JSON.stringify(m.generatedImage) : null,
          model: m.model ?? model ?? null,
          created_at: m.createdAt ?? now,
        });
      }
    });
    tx();
    return getChatById(chatId);
  }

  function updateChat(chatId, { title, titleCustomized, model, updatedAt }) {
    const existing = db.prepare('SELECT id, title, title_customized, model FROM chats WHERE id = ?').get(chatId);
    if (!existing) return null;

    const nextTitle = typeof title === 'string' && title.trim() ? title.trim() : existing.title;
    const nextCustomized =
      titleCustomized !== undefined ? (titleCustomized ? 1 : 0) : existing.title_customized;
    const nextModel = model !== undefined ? model : existing.model;
    const nextUpdated = updatedAt ?? Date.now();

    db.prepare(
      'UPDATE chats SET title = ?, title_customized = ?, model = ?, updated_at = ? WHERE id = ?'
    ).run(nextTitle, nextCustomized, nextModel, nextUpdated, chatId);

    return getChatById(chatId);
  }

  function deleteChat(chatId) {
    const tx = db.transaction(() => {
      if (vecEnabled) {
        db.prepare(
          'DELETE FROM vec_rag_chunks WHERE chunk_id IN (SELECT id FROM rag_chunks WHERE chat_id = ?)'
        ).run(chatId);
      }
      const res = db.prepare('DELETE FROM chats WHERE id = ?').run(chatId);
      return res.changes > 0;
    });
    return tx();
  }

  function getChatMessages(chatId) {
    return db
      .prepare(
        'SELECT id, chat_id, role, content, thinking, images_json, sources_json, tool_calls_json, generated_image_json, model, created_at FROM messages WHERE chat_id = ? ORDER BY created_at ASC'
      )
      .all(chatId)
      .map(hydrateMessageRow);
  }

  function appendMessages(chatId, messages, model) {
    const now = Date.now();
    const tx = db.transaction(() => {
      for (const m of messages) {
        insertMessageStmt.run({
          id: m.id || crypto.randomUUID(),
          chat_id: chatId,
          role: m.role,
          content: m.content ?? '',
          thinking: m.thinking ?? null,
          images_json: m.images && m.images.length > 0 ? JSON.stringify(m.images) : null,
          sources_json: m.sources && m.sources.length > 0 ? JSON.stringify(m.sources) : null,
          tool_calls_json: m.toolCalls && m.toolCalls.length > 0 ? JSON.stringify(m.toolCalls) : null,
          generated_image_json: m.generatedImage ? JSON.stringify(m.generatedImage) : null,
          model: m.model ?? model ?? null,
          created_at: m.createdAt ?? now,
        });
      }
      db.prepare('UPDATE chats SET model = COALESCE(?, model), updated_at = ? WHERE id = ?').run(
        model ?? null,
        now,
        chatId
      );
    });
    tx();
    return getChatMessages(chatId);
  }

  function replaceChatMessages(chatId, messages, model) {
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM messages WHERE chat_id = ?').run(chatId);
      for (const m of messages) {
        insertMessageStmt.run({
          id: m.id || crypto.randomUUID(),
          chat_id: chatId,
          role: m.role,
          content: m.content ?? '',
          thinking: m.thinking ?? null,
          images_json: m.images && m.images.length > 0 ? JSON.stringify(m.images) : null,
          sources_json: m.sources && m.sources.length > 0 ? JSON.stringify(m.sources) : null,
          tool_calls_json: m.toolCalls && m.toolCalls.length > 0 ? JSON.stringify(m.toolCalls) : null,
          generated_image_json: m.generatedImage ? JSON.stringify(m.generatedImage) : null,
          model: m.model ?? model ?? null,
          created_at: m.createdAt ?? now,
        });
      }
      db.prepare('UPDATE chats SET model = COALESCE(?, model), updated_at = ? WHERE id = ?').run(
        model ?? null,
        now,
        chatId
      );
    });
    tx();
    return getChatMessages(chatId);
  }

  function updateSingleMessage(chatId, messageId, patch) {
    const existing = db
      .prepare('SELECT id, content, thinking, sources_json, images_json, tool_calls_json, generated_image_json FROM messages WHERE id = ? AND chat_id = ?')
      .get(messageId, chatId);
    if (!existing) return false;

    const nextContent = patch.content !== undefined ? patch.content : existing.content;
    const nextThinking = patch.thinking !== undefined ? patch.thinking : existing.thinking;
    const nextSources =
      patch.sources !== undefined
        ? patch.sources && patch.sources.length > 0
          ? JSON.stringify(patch.sources)
          : null
        : existing.sources_json;
    const nextImages =
      patch.images !== undefined
        ? patch.images && patch.images.length > 0
          ? JSON.stringify(patch.images)
          : null
        : existing.images_json;
    const nextToolCalls =
      patch.toolCalls !== undefined
        ? patch.toolCalls && patch.toolCalls.length > 0
          ? JSON.stringify(patch.toolCalls)
          : null
        : existing.tool_calls_json;
    const nextGeneratedImage =
      patch.generatedImage !== undefined
        ? patch.generatedImage
          ? JSON.stringify(patch.generatedImage)
          : null
        : existing.generated_image_json;

    db.prepare(
      'UPDATE messages SET content = ?, thinking = ?, sources_json = ?, images_json = ?, tool_calls_json = ?, generated_image_json = ? WHERE id = ? AND chat_id = ?'
    ).run(nextContent, nextThinking, nextSources, nextImages, nextToolCalls, nextGeneratedImage, messageId, chatId);
    db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(Date.now(), chatId);
    return true;
  }

  function searchChatsAndMessages(rawQuery) {
    const ftsQuery = sanitizeFtsQuery(rawQuery);
    if (!ftsQuery) return [];

    const titleMatches = db
      .prepare(`
        SELECT
          c.id AS chatId,
          c.title AS title,
          c.updated_at AS updatedAt,
          snippet(chats_fts, 0, '<mark>', '</mark>', '…', 12) AS snippet,
          bm25(chats_fts) AS rank
        FROM chats_fts
        JOIN chats c ON c.rowid = chats_fts.rowid
        WHERE chats_fts MATCH ?
        ORDER BY rank ASC, c.updated_at DESC
        LIMIT 20
      `)
      .all(ftsQuery);

    const msgMatches = db
      .prepare(`
        SELECT
          c.id AS chatId,
          c.title AS title,
          c.updated_at AS updatedAt,
          snippet(messages_fts, 0, '<mark>', '</mark>', '…', 14) AS snippet,
          bm25(messages_fts) AS rank
        FROM messages_fts
        JOIN messages m ON m.rowid = messages_fts.rowid
        JOIN chats c ON c.id = m.chat_id
        WHERE messages_fts MATCH ?
        ORDER BY rank ASC, c.updated_at DESC
        LIMIT 30
      `)
      .all(ftsQuery);

    const merged = new Map();
    for (const row of titleMatches) {
      merged.set(row.chatId, {
        chatId: row.chatId,
        title: row.title,
        updatedAt: row.updatedAt,
        snippet: row.snippet || row.title,
        rank: row.rank - 1.0,
      });
    }
    for (const row of msgMatches) {
      const existing = merged.get(row.chatId);
      if (!existing || row.rank < existing.rank) {
        merged.set(row.chatId, {
          chatId: row.chatId,
          title: row.title,
          updatedAt: row.updatedAt,
          snippet: row.snippet || row.title,
          rank: row.rank,
        });
      }
    }

    return Array.from(merged.values())
      .sort((a, b) => a.rank - b.rank || b.updatedAt - a.updatedAt)
      .slice(0, 20)
      .map(({ chatId, title, updatedAt, snippet }) => ({
        chatId,
        title,
        updatedAt,
        snippet,
      }));
  }

  // Settings
  function getSettings() {
    const rows = db.prepare('SELECT key, value_json FROM settings').all();
    const result = { ...DEFAULT_SETTINGS_MAP };
    for (const row of rows) {
      if (row.key in result) {
        result[row.key] = parseJsonSafe(row.value_json, result[row.key]);
      } else {
        result[row.key] = parseJsonSafe(row.value_json, null);
      }
    }
    return result;
  }

  function putSettings(patch) {
    const now = Date.now();
    const upsert = db.prepare(
      'INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
    );
    const tx = db.transaction(() => {
      for (const [key, value] of Object.entries(patch || {})) {
        if (value === undefined) continue;
        upsert.run(key, JSON.stringify(value), now);
      }
    });
    tx();
    return getSettings();
  }

  // Memories
  function listMemories() {
    return db
      .prepare(
        'SELECT id, content, category, source_chat_id, enabled, created_at, updated_at FROM memories ORDER BY updated_at DESC'
      )
      .all()
      .map((r) => ({
        id: r.id,
        content: r.content,
        category: r.category,
        sourceChatId: r.source_chat_id,
        enabled: Boolean(r.enabled),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
  }

  function createMemory({ content, category = 'general', sourceChatId = null, enabled = true }) {
    const trimmed = String(content || '').trim();
    if (!trimmed) throw new Error('Memory content cannot be empty.');
    const normCat = normalizeCategory(category);

    // Deduplicate case-insensitively
    const existing = db
      .prepare('SELECT id, content, category, source_chat_id, enabled, created_at, updated_at FROM memories WHERE lower(trim(content)) = lower(?)')
      .get(trimmed);
    if (existing) {
      return {
        id: existing.id,
        content: existing.content,
        category: existing.category,
        sourceChatId: existing.source_chat_id,
        enabled: Boolean(existing.enabled),
        createdAt: existing.created_at,
        updatedAt: existing.updated_at,
        duplicate: true,
      };
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    const safeSourceChat =
      sourceChatId && db.prepare('SELECT 1 FROM chats WHERE id = ?').get(sourceChatId)
        ? sourceChatId
        : null;

    db.prepare(
      'INSERT INTO memories (id, content, category, source_chat_id, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, trimmed, normCat, safeSourceChat, enabled ? 1 : 0, now, now);

    return {
      id,
      content: trimmed,
      category: normCat,
      sourceChatId: safeSourceChat,
      enabled: Boolean(enabled),
      createdAt: now,
      updatedAt: now,
      duplicate: false,
    };
  }

  function updateMemory(id, patch) {
    const existing = db
      .prepare('SELECT id, content, category, source_chat_id, enabled, created_at, updated_at FROM memories WHERE id = ?')
      .get(id);
    if (!existing) return null;

    const nextContent =
      typeof patch.content === 'string' && patch.content.trim()
        ? patch.content.trim()
        : existing.content;
    const nextCategory =
      patch.category !== undefined ? normalizeCategory(patch.category) : existing.category;
    const nextEnabled =
      patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled;
    const now = Date.now();

    db.prepare(
      'UPDATE memories SET content = ?, category = ?, enabled = ?, updated_at = ? WHERE id = ?'
    ).run(nextContent, nextCategory, nextEnabled, now, id);

    return {
      id,
      content: nextContent,
      category: nextCategory,
      sourceChatId: existing.source_chat_id,
      enabled: Boolean(nextEnabled),
      createdAt: existing.created_at,
      updatedAt: now,
    };
  }

  function deleteMemory(id) {
    const res = db.prepare('DELETE FROM memories WHERE id = ?').run(id);
    return res.changes > 0;
  }

  function getEnabledMemoriesBlock({ maxChars = 1500, limit = 20 } = {}) {
    const rows = db
      .prepare(
        'SELECT content, category FROM memories WHERE enabled = 1 ORDER BY updated_at DESC LIMIT ?'
      )
      .all(limit);

    if (rows.length === 0) return '';

    const lines = [];
    let total = 0;
    for (const r of rows) {
      const line = `- [${r.category}] ${r.content}`;
      if (total + line.length + 1 > maxChars && lines.length > 0) break;
      lines.push(line);
      total += line.length + 1;
    }

    if (lines.length === 0) return '';
    return [
      'Known context about the user (use naturally when relevant, do not repeat back unprompted):',
      ...lines,
    ].join('\n');
  }

  // Migration from localStorage + legacy .kora-rag JSON files
  function migrateLegacyData({ chats = [], settings = {}, legacyRagDir = null }) {
    const now = Date.now();
    let importedChats = 0;
    let importedRagDocs = 0;

    const insertChatIgnore = db.prepare(`
      INSERT OR IGNORE INTO chats (id, title, title_customized, model, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertMsgIgnore = db.prepare(`
      INSERT OR IGNORE INTO messages (id, chat_id, role, content, thinking, images_json, sources_json, model, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertSettingIgnore = db.prepare(`
      INSERT OR IGNORE INTO settings (key, value_json, updated_at)
      VALUES (?, ?, ?)
    `);
    const insertDocIgnore = db.prepare(`
      INSERT OR IGNORE INTO rag_documents (id, chat_id, filename, mime_type, chunk_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertChunkStmt = db.prepare(`
      INSERT INTO rag_chunks (doc_id, chat_id, filename, page_or_section, content, embedding_blob)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertVecStmt = vecEnabled
      ? db.prepare('INSERT INTO vec_rag_chunks (chunk_id, embedding) VALUES (?, ?)')
      : null;

    const tx = db.transaction(() => {
      for (const chat of chats) {
        if (!chat || !chat.id) continue;
        const cRes = insertChatIgnore.run(
          chat.id,
          chat.title || 'New chat',
          chat.titleCustomized ? 1 : 0,
          chat.model || null,
          chat.createdAt || now,
          chat.updatedAt || now
        );
        if (cRes.changes > 0) importedChats += 1;

        if (Array.isArray(chat.messages)) {
          for (const m of chat.messages) {
            if (!m || !m.id) continue;
            insertMsgIgnore.run(
              m.id,
              chat.id,
              m.role || 'user',
              m.content ?? '',
              m.thinking ?? null,
              m.images && m.images.length > 0 ? JSON.stringify(m.images) : null,
              m.sources && m.sources.length > 0 ? JSON.stringify(m.sources) : null,
              m.model ?? chat.model ?? null,
              m.createdAt || now
            );
          }
        }
      }

      if (settings && typeof settings === 'object') {
        for (const [key, value] of Object.entries(settings)) {
          if (value === undefined) continue;
          insertSettingIgnore.run(key, JSON.stringify(value), now);
        }
      }

      if (legacyRagDir && fs.existsSync(legacyRagDir)) {
        const entries = fs.readdirSync(legacyRagDir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
          try {
            const raw = fs.readFileSync(path.join(legacyRagDir, entry.name), 'utf8');
            const parsed = JSON.parse(raw);
            if (!parsed?.chatId || !Array.isArray(parsed.files) || !Array.isArray(parsed.chunks)) {
              continue;
            }
            const chatExists = db.prepare('SELECT 1 FROM chats WHERE id = ?').get(parsed.chatId);
            if (!chatExists) continue;

            for (const file of parsed.files) {
              if (!file?.fileId) continue;
              const docRes = insertDocIgnore.run(
                file.fileId,
                parsed.chatId,
                file.filename || 'document',
                file.mimeType || 'application/octet-stream',
                file.chunkCount || 0,
                file.createdAt || now
              );
              if (docRes.changes > 0) {
                importedRagDocs += 1;
                const fileChunks = parsed.chunks.filter((c) => c.fileId === file.fileId);
                for (const c of fileChunks) {
                  const embArr = Array.isArray(c.embedding) ? c.embedding : null;
                  const blob = embArr ? floatArrayToBlob(embArr) : null;
                  const r = insertChunkStmt.run(
                    file.fileId,
                    parsed.chatId,
                    c.filename || file.filename || 'document',
                    c.section || 'Section',
                    c.text || '',
                    blob
                  );
                  if (insertVecStmt && embArr && embArr.length === embeddingDim) {
                    insertVecStmt.run(BigInt(r.lastInsertRowid), new Float32Array(embArr));
                  }
                }
              }
            }
          } catch {
            // Skip malformed legacy RAG files cleanly
          }
        }
      }
    });

    tx();
    return { importedChats, importedRagDocs };
  }

  // Safe Single-File Backup & JSON Export/Import
  function createVacuumBackup(targetPath) {
    const escaped = targetPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
  }

  function exportJsonBackup() {
    return {
      version: 1,
      exportedAt: Date.now(),
      chats: listChats({ includeMessages: true }),
      settings: getSettings(),
      memories: listMemories(),
    };
  }

  function importJsonBackup(payload) {
    const chatsList = Array.isArray(payload?.chats) ? payload.chats : [];
    const memoriesList = Array.isArray(payload?.memories) ? payload.memories : [];
    const settingsObj =
      payload?.settings && typeof payload.settings === 'object' ? payload.settings : {};

    let importedChats = 0;
    let importedMemories = 0;

    const tx = db.transaction(() => {
      const insertChatIgnore = db.prepare(`
        INSERT OR IGNORE INTO chats (id, title, title_customized, model, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const insertMsgIgnore = db.prepare(`
        INSERT OR IGNORE INTO messages (id, chat_id, role, content, thinking, images_json, sources_json, tool_calls_json, model, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertMemoryIgnore = db.prepare(`
        INSERT OR IGNORE INTO memories (id, content, category, source_chat_id, enabled, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      for (const c of chatsList) {
        if (!c?.id) continue;
        const r = insertChatIgnore.run(
          c.id,
          c.title || 'Imported chat',
          c.titleCustomized ? 1 : 0,
          c.model || null,
          c.createdAt || Date.now(),
          c.updatedAt || Date.now()
        );
        if (r.changes > 0) importedChats += 1;

        if (Array.isArray(c.messages)) {
          for (const m of c.messages) {
            if (!m?.id) continue;
            insertMsgIgnore.run(
              m.id,
              c.id,
              m.role || 'user',
              m.content ?? '',
              m.thinking ?? null,
              m.images && m.images.length > 0 ? JSON.stringify(m.images) : null,
              m.sources && m.sources.length > 0 ? JSON.stringify(m.sources) : null,
              m.toolCalls && m.toolCalls.length > 0 ? JSON.stringify(m.toolCalls) : null,
              m.model ?? c.model ?? null,
              m.createdAt || Date.now()
            );
          }
        }
      }

      for (const mem of memoriesList) {
        if (!mem?.content) continue;
        const r = insertMemoryIgnore.run(
          mem.id || crypto.randomUUID(),
          String(mem.content).trim(),
          normalizeCategory(mem.category),
          null,
          mem.enabled === false ? 0 : 1,
          mem.createdAt || Date.now(),
          mem.updatedAt || Date.now()
        );
        if (r.changes > 0) importedMemories += 1;
      }

      if (Object.keys(settingsObj).length > 0) {
        putSettings(settingsObj);
      }
    });

    tx();
    return { importedChats, importedMemories };
  }

  // MCP Servers
  function hydrateMcpServer(row) {
    return {
      id: row.id,
      name: row.name,
      transport: row.transport === 'http' ? 'http' : 'stdio',
      command: row.command || '',
      args: parseJsonSafe(row.args_json, []),
      env: parseJsonSafe(row.env_json, {}),
      url: row.url || '',
      enabled: Boolean(row.enabled),
      askBeforeRunning: Boolean(row.ask_before_running),
      askTools: parseJsonSafe(row.ask_tools_json, []),
      createdAt: row.created_at,
    };
  }

  function sanitizeMcpServerId(nameOrId) {
    const base = String(nameOrId || 'mcp')
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'mcp';
    let candidate = base;
    let suffix = 1;
    while (db.prepare('SELECT 1 FROM mcp_servers WHERE id = ?').get(candidate)) {
      suffix += 1;
      candidate = `${base}_${suffix}`;
    }
    return candidate;
  }

  function listMcpServers() {
    return db
      .prepare(
        'SELECT id, name, transport, command, args_json, env_json, url, enabled, ask_before_running, ask_tools_json, created_at FROM mcp_servers ORDER BY created_at ASC'
      )
      .all()
      .map(hydrateMcpServer);
  }

  function getMcpServer(id) {
    const row = db
      .prepare(
        'SELECT id, name, transport, command, args_json, env_json, url, enabled, ask_before_running, ask_tools_json, created_at FROM mcp_servers WHERE id = ?'
      )
      .get(id);
    return row ? hydrateMcpServer(row) : null;
  }

  function createMcpServer({
    id,
    name,
    transport = 'stdio',
    command = '',
    args = [],
    env = {},
    url = '',
    enabled = false,
    askBeforeRunning = false,
    askTools = [],
  }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('MCP server name is required.');
    const cleanTransport = transport === 'http' ? 'http' : 'stdio';
    if (cleanTransport === 'stdio' && !String(command || '').trim()) {
      throw new Error('Command is required for stdio MCP servers.');
    }
    if (cleanTransport === 'http' && !String(url || '').trim()) {
      throw new Error('URL is required for HTTP MCP servers.');
    }

    const serverId = id ? sanitizeMcpServerId(id) : sanitizeMcpServerId(cleanName);
    const now = Date.now();
    db.prepare(
      `INSERT INTO mcp_servers (id, name, transport, command, args_json, env_json, url, enabled, ask_before_running, ask_tools_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      serverId,
      cleanName,
      cleanTransport,
      cleanTransport === 'stdio' ? String(command).trim() : null,
      JSON.stringify(Array.isArray(args) ? args.map(String) : []),
      JSON.stringify(env && typeof env === 'object' ? env : {}),
      cleanTransport === 'http' ? String(url).trim() : null,
      enabled ? 1 : 0,
      askBeforeRunning ? 1 : 0,
      JSON.stringify(Array.isArray(askTools) ? askTools.map(String) : []),
      now
    );

    return getMcpServer(serverId);
  }

  function updateMcpServer(id, patch) {
    const existing = getMcpServer(id);
    if (!existing) return null;

    const nextName =
      typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : existing.name;
    const nextTransport =
      patch.transport !== undefined ? (patch.transport === 'http' ? 'http' : 'stdio') : existing.transport;
    const nextCommand =
      patch.command !== undefined ? String(patch.command || '').trim() : existing.command;
    const nextArgs =
      patch.args !== undefined ? (Array.isArray(patch.args) ? patch.args.map(String) : []) : existing.args;
    const nextEnv =
      patch.env !== undefined ? (patch.env && typeof patch.env === 'object' ? patch.env : {}) : existing.env;
    const nextUrl =
      patch.url !== undefined ? String(patch.url || '').trim() : existing.url;
    const nextEnabled =
      patch.enabled !== undefined ? Boolean(patch.enabled) : existing.enabled;
    const nextAskBeforeRunning =
      patch.askBeforeRunning !== undefined
        ? Boolean(patch.askBeforeRunning)
        : existing.askBeforeRunning;
    const nextAskTools =
      patch.askTools !== undefined
        ? Array.isArray(patch.askTools)
          ? patch.askTools.map(String)
          : []
        : existing.askTools;

    if (nextTransport === 'stdio' && !nextCommand) {
      throw new Error('Command is required for stdio MCP servers.');
    }
    if (nextTransport === 'http' && !nextUrl) {
      throw new Error('URL is required for HTTP MCP servers.');
    }

    db.prepare(
      `UPDATE mcp_servers
       SET name = ?, transport = ?, command = ?, args_json = ?, env_json = ?, url = ?, enabled = ?, ask_before_running = ?, ask_tools_json = ?
       WHERE id = ?`
    ).run(
      nextName,
      nextTransport,
      nextTransport === 'stdio' ? nextCommand : null,
      JSON.stringify(nextArgs),
      JSON.stringify(nextEnv),
      nextTransport === 'http' ? nextUrl : null,
      nextEnabled ? 1 : 0,
      nextAskBeforeRunning ? 1 : 0,
      JSON.stringify(nextAskTools),
      id
    );

    return getMcpServer(id);
  }

  function deleteMcpServer(id) {
    const res = db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
    return res.changes > 0;
  }

  function getDbSizeBytes() {
    let total = 0;
    for (const suffix of ['', '-wal', '-shm']) {
      const p = `${dbPath}${suffix}`;
      if (fs.existsSync(p)) {
        total += fs.statSync(p).size;
      }
    }
    return total;
  }

  return {
    db,
    dbPath,
    vecEnabled,
    embeddingDim,
    listChats,
    getChatById,
    createChat,
    updateChat,
    deleteChat,
    getChatMessages,
    appendMessages,
    replaceChatMessages,
    updateSingleMessage,
    searchChatsAndMessages,
    getSettings,
    putSettings,
    listMemories,
    createMemory,
    updateMemory,
    deleteMemory,
    getEnabledMemoriesBlock,
    migrateLegacyData,
    createVacuumBackup,
    exportJsonBackup,
    importJsonBackup,
    listMcpServers,
    getMcpServer,
    createMcpServer,
    updateMcpServer,
    deleteMcpServer,
    getDbSizeBytes,
    createGeneratedImage: (rec) => {
      const id = rec.id || crypto.randomUUID();
      const now = rec.createdAt ?? Date.now();
      db.prepare(`
        INSERT INTO generated_images (
          id, conversation_id, message_id, parent_image_id, prompt, enhanced_prompt,
          model, base_model, provider, width, height, steps, seed, file_path,
          reference_paths_json, duration_ms, created_at
        ) VALUES (
          @id, @conversation_id, @message_id, @parent_image_id, @prompt, @enhanced_prompt,
          @model, @base_model, @provider, @width, @height, @steps, @seed, @file_path,
          @reference_paths_json, @duration_ms, @created_at
        )
      `).run({
        id,
        conversation_id: rec.conversationId ?? null,
        message_id: rec.messageId ?? null,
        parent_image_id: rec.parentImageId ?? null,
        prompt: rec.prompt,
        enhanced_prompt: rec.enhancedPrompt ?? null,
        model: rec.model,
        base_model: rec.baseModel ?? null,
        provider: rec.provider || 'local-mflux',
        width: rec.width,
        height: rec.height,
        steps: rec.steps ?? null,
        seed: rec.seed ?? null,
        file_path: rec.filePath,
        reference_paths_json:
          rec.referencePaths && rec.referencePaths.length > 0
            ? JSON.stringify(rec.referencePaths)
            : null,
        duration_ms: rec.durationMs ?? null,
        created_at: now,
      });
      return toGeneratedImageDto(
        db.prepare('SELECT * FROM generated_images WHERE id = ?').get(id)
      );
    },
    getGeneratedImageRecord: (id) => {
      return db.prepare('SELECT * FROM generated_images WHERE id = ?').get(id) || null;
    },
    getGeneratedImage: (id) => {
      const row = db.prepare('SELECT * FROM generated_images WHERE id = ?').get(id);
      return row ? toGeneratedImageDto(row) : null;
    },
    listGeneratedImages: ({ search = '', limit = 80, offset = 0 } = {}) => {
      const trimmed = typeof search === 'string' ? search.trim() : '';
      if (trimmed) {
        const pattern = `%${trimmed}%`;
        return db
          .prepare(
            'SELECT * FROM generated_images WHERE prompt LIKE ? OR COALESCE(enhanced_prompt, \'\') LIKE ? OR model LIKE ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
          )
          .all(pattern, pattern, pattern, limit, offset)
          .map(toGeneratedImageDto);
      }
      return db
        .prepare('SELECT * FROM generated_images ORDER BY created_at DESC LIMIT ? OFFSET ?')
        .all(limit, offset)
        .map(toGeneratedImageDto);
    },
    getGeneratedImageChain: (id) => {
      const start = db.prepare('SELECT * FROM generated_images WHERE id = ?').get(id);
      if (!start) return [];
      const visited = new Set([start.id]);
      let root = start;
      let cursor = start;
      while (cursor.parent_image_id && !visited.has(cursor.parent_image_id)) {
        const parent = db
          .prepare('SELECT * FROM generated_images WHERE id = ?')
          .get(cursor.parent_image_id);
        if (!parent) break;
        visited.add(parent.id);
        root = parent;
        cursor = parent;
      }
      // BFS forward from root preserving chronological order along lineage
      const queue = [root];
      const seen = new Set([root.id]);
      const chain = [];
      const childStmt = db.prepare(
        'SELECT * FROM generated_images WHERE parent_image_id = ? ORDER BY created_at ASC'
      );
      while (queue.length > 0 && chain.length < 30) {
        const node = queue.shift();
        chain.push(toGeneratedImageDto(node));
        const children = childStmt.all(node.id);
        for (const ch of children) {
          if (!seen.has(ch.id)) {
            seen.add(ch.id);
            queue.push(ch);
          }
        }
      }
      return chain;
    },
    deleteGeneratedImage: (id) => {
      const row = db.prepare('SELECT * FROM generated_images WHERE id = ?').get(id);
      if (!row) return null;
      db.prepare('DELETE FROM generated_images WHERE id = ?').run(id);
      return row;
    },
  };

  function toGeneratedImageDto(row) {
    if (!row) return null;
    return {
      id: row.id,
      conversationId: row.conversation_id ?? null,
      messageId: row.message_id ?? null,
      parentImageId: row.parent_image_id ?? null,
      prompt: row.prompt,
      enhancedPrompt: row.enhanced_prompt ?? null,
      model: row.model,
      baseModel: row.base_model ?? null,
      provider: row.provider,
      width: row.width,
      height: row.height,
      steps: row.steps ?? null,
      seed: row.seed ?? null,
      url: `/api/images/file/${encodeURIComponent(row.id)}`,
      durationMs: row.duration_ms ?? null,
      createdAt: row.created_at,
    };
  }
}
