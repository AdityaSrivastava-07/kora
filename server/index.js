import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  createPendingConfirmationsStore,
  runAgentChatStream,
} from './agentLoop.js';
import { initDatabase } from './db.js';
import { McpManager } from './mcpManager.js';
import {
  deleteChatImages,
  resolveChatImageFile,
  saveChatImage,
} from './images.js';
import {
  ImageGenError,
  cancelActiveJob,
  clearHfIncompleteShards,
  deleteHfCacheRepo,
  getImageStudioStatus,
  inspectHfImageCache,
  resolveConfinedImagePath,
  runImageGenerationStream,
} from './imageGen.js';
import {
  createFullBackupZip,
  formatConversationAsMarkdown,
  slugifyFilename,
  validateAndRestoreBackupZip,
} from './backup.js';
import {
  inspectSystemDependencies,
  streamOllamaModelPull,
} from './system.js';
import { checkForUpdates } from './updates.js';
import {
  RagError,
  deleteChatDocument,
  listChatDocuments,
  queryChatDocuments,
  uploadDocument,
} from './rag.js';
import { countIndexableNotes } from './tools/notesTool.js';
import { testMacOsPermissions } from './tools/macOsTool.js';
import { testSearxngConnection } from './tools/webSearchTool.js';
import {
  exportTrainingSplitZip,
  getTrainingJsonlBuffer,
  listTrainingExamples,
  removeTrainingExample,
  saveTrainingExample,
} from './training.js';
import {
  MAX_WAV_BYTES,
  VoiceError,
  getVoiceStatus,
  initKokoroEngine,
  synthesizeSpeech,
  transcribeAudioBuffer,
} from './voice.js';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const RAG_DIR = process.env.KORA_DATA_DIR
  ? path.join(path.resolve(process.env.KORA_DATA_DIR), 'rag-cache')
  : path.join(ROOT_DIR, '.kora-rag');
const IMAGES_DIR = path.join(RAG_DIR, 'images');
const DATA_DIR = process.env.KORA_DATA_DIR
  ? path.resolve(process.env.KORA_DATA_DIR)
  : path.join(ROOT_DIR, 'data');

const PORT = Number(process.env.PORT || 3001);
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';
const DEFAULT_SEARXNG_URL = process.env.SEARXNG_URL || 'http://localhost:8080';
const ollamaUrl = new URL(OLLAMA_HOST);

const dbHandle = initDatabase({ dataDir: DATA_DIR });
const mcpManager = new McpManager(dbHandle);
const pendingConfirmations = createPendingConfirmationsStore();
void mcpManager.syncFromDb();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 35 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        req.destroy();
        reject(new RagError('Request payload exceeds maximum allowed size.', 413, 'FILE_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new RagError('Invalid JSON request body.', 400, 'INVALID_JSON'));
      }
    });

    req.on('error', (err) => {
      reject(new RagError(err.message, 400, 'REQUEST_ERROR'));
    });
  });
}

function proxyToOllama(req, res, targetPath, { headerTimeoutMs = 10000 } = {}) {
  setCorsHeaders(res);

  const options = {
    protocol: ollamaUrl.protocol,
    hostname: ollamaUrl.hostname,
    port: ollamaUrl.port || (ollamaUrl.protocol === 'https:' ? 443 : 80),
    path: targetPath,
    method: req.method,
    headers: {
      'Content-Type': req.headers['content-type'] || 'application/json',
      Accept: req.headers.accept || '*/*',
    },
  };

  let clientClosed = false;
  let headersReceived = false;

  const upstreamReq = http.request(options, (upstreamRes) => {
    headersReceived = true;
    clearTimeout(connectTimer);

    const headers = {
      'Content-Type': upstreamRes.headers['content-type'] || 'application/x-ndjson',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    };

    res.writeHead(upstreamRes.statusCode || 200, headers);
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    upstreamRes.on('data', (chunk) => {
      if (!clientClosed && !res.writableEnded) {
        res.write(chunk);
      }
    });

    upstreamRes.on('end', () => {
      if (!res.writableEnded) {
        res.end();
      }
    });

    upstreamRes.on('error', () => {
      if (!res.writableEnded) {
        res.end();
      }
    });
  });

  const connectTimer = setTimeout(() => {
    if (!headersReceived && !clientClosed && !res.writableEnded) {
      upstreamReq.destroy(new Error(`Timed out connecting to Ollama at ${OLLAMA_HOST}`));
    }
  }, headerTimeoutMs);

  upstreamReq.on('error', (err) => {
    clearTimeout(connectTimer);
    if (clientClosed || res.writableEnded) return;
    if (!res.headersSent) {
      sendJson(res, 502, {
        error: `Cannot connect to local Ollama server at ${OLLAMA_HOST}. Make sure Ollama is running.`,
        details: err.message,
      });
    } else {
      res.end();
    }
  });

  res.on('close', () => {
    clearTimeout(connectTimer);
    if (!res.writableFinished) {
      clientClosed = true;
      upstreamReq.destroy();
    }
  });

  if (req.method === 'GET' || req.method === 'HEAD') {
    upstreamReq.end();
  } else {
    req.pipe(upstreamReq);
  }
}

function forwardJsonBufferToOllama(req, res, targetPath, payloadBuffer, { headerTimeoutMs = 60000 } = {}) {
  setCorsHeaders(res);

  const options = {
    protocol: ollamaUrl.protocol,
    hostname: ollamaUrl.hostname,
    port: ollamaUrl.port || (ollamaUrl.protocol === 'https:' ? 443 : 80),
    path: targetPath,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': payloadBuffer.length,
      Accept: req.headers.accept || '*/*',
    },
  };

  let clientClosed = false;
  let headersReceived = false;

  const upstreamReq = http.request(options, (upstreamRes) => {
    headersReceived = true;
    clearTimeout(connectTimer);

    res.writeHead(upstreamRes.statusCode || 200, {
      'Content-Type': upstreamRes.headers['content-type'] || 'application/x-ndjson',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    upstreamRes.on('data', (chunk) => {
      if (!clientClosed && !res.writableEnded) {
        res.write(chunk);
      }
    });

    upstreamRes.on('end', () => {
      if (!res.writableEnded) {
        res.end();
      }
    });

    upstreamRes.on('error', () => {
      if (!res.writableEnded) {
        res.end();
      }
    });
  });

  const connectTimer = setTimeout(() => {
    if (!headersReceived && !clientClosed && !res.writableEnded) {
      upstreamReq.destroy(new Error(`Timed out connecting to Ollama at ${OLLAMA_HOST}`));
    }
  }, headerTimeoutMs);

  upstreamReq.on('error', (err) => {
    clearTimeout(connectTimer);
    if (clientClosed || res.writableEnded) return;
    if (!res.headersSent) {
      sendJson(res, 502, {
        error: `Cannot connect to local Ollama server at ${OLLAMA_HOST}. Make sure Ollama is running.`,
        details: err.message,
      });
    } else {
      res.end();
    }
  });

  res.on('close', () => {
    clearTimeout(connectTimer);
    if (!res.writableFinished) {
      clientClosed = true;
      upstreamReq.destroy();
    }
  });

  upstreamReq.end(payloadBuffer);
}

async function handleChatEndpoint(req, res) {
  let body;
  try {
    body = await readJsonBody(req, 35 * 1024 * 1024);
  } catch (err) {
    sendJson(res, 400, {
      error: err instanceof Error ? err.message : 'Invalid chat request body.',
    });
    return;
  }

  const useTools = Boolean(body?.useTools);
  if (body && typeof body === 'object' && 'useTools' in body) {
    delete body.useTools;
  }

  if (!useTools || body?.stream === false) {
    const buf = Buffer.from(JSON.stringify(body || {}), 'utf8');
    forwardJsonBufferToOllama(req, res, '/api/chat', buf, { headerTimeoutMs: 60000 });
    return;
  }

  setCorsHeaders(res);
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) {
      controller.abort();
    }
  };
  res.on('close', onClose);

  try {
    await runAgentChatStream({
      res,
      body,
      ollamaHost: OLLAMA_HOST,
      dbHandle,
      mcpManager,
      pendingConfirmations,
      signal: controller.signal,
    });
  } finally {
    res.off('close', onClose);
  }
}

async function handleToolsApi(req, res, urlPath) {
  try {
    if (req.method === 'POST' && urlPath === '/api/tools/confirm') {
      const body = await readJsonBody(req, 256 * 1024);
      const confirmationId = String(body.confirmationId || '');
      const approved = Boolean(body.approved);
      const ok = pendingConfirmations.resolveConfirmation(confirmationId, approved);
      sendJson(res, ok ? 200 : 404, { ok });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/tools/notes/stats') {
      const fullUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
      const requestedPath = fullUrl.searchParams.get('path');
      const folderPath =
        requestedPath !== null ? requestedPath : dbHandle.getSettings().notesFolderPath;
      const stats = countIndexableNotes(folderPath);
      sendJson(res, 200, stats);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/tools/notes/browse') {
      if (process.platform !== 'darwin') {
        sendJson(res, 400, { error: 'Native folder picker is only available on macOS.' });
        return;
      }
      try {
        const { stdout } = await execFileAsync(
          'osascript',
          ['-e', 'POSIX path of (choose folder with prompt "Select your local notes folder for Kora")'],
          { timeout: 60000 }
        );
        const picked = stdout.trim().replace(/\/+$/, '') || '/';
        const stats = countIndexableNotes(picked);
        sendJson(res, 200, { canceled: false, path: picked, ...stats });
      } catch (err) {
        const msg = [err?.stderr, err?.message].filter(Boolean).join(' ');
        if (msg.includes('-128') || msg.toLowerCase().includes('cancel')) {
          sendJson(res, 200, { canceled: true });
          return;
        }
        sendJson(res, 500, {
          error: 'Could not open folder picker. You can also paste the folder path directly.',
        });
      }
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/tools/macos/test') {
      const result = await testMacOsPermissions();
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/tools/websearch/test') {
      const body = await readJsonBody(req, 256 * 1024);
      const searxngUrl =
        typeof body.searxngUrl === 'string' && body.searxngUrl.trim()
          ? body.searxngUrl.trim()
          : dbHandle.getSettings().searxngUrl || DEFAULT_SEARXNG_URL;
      const result = await testSearxngConnection(searxngUrl);
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 404, { error: 'Unknown tools endpoint.' });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Tools API error.',
    });
  }
}

async function handleMcpApi(req, res, urlPath) {
  try {
    if (req.method === 'GET' && urlPath === '/api/mcp/servers') {
      sendJson(res, 200, { servers: mcpManager.listServerViews() });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/mcp/servers') {
      const body = await readJsonBody(req, 1024 * 1024);
      const created = dbHandle.createMcpServer(body);
      const view = await mcpManager.connectServer(created);
      sendJson(res, 201, { server: view });
      return;
    }

    const reconnectMatch = /^\/api\/mcp\/servers\/([^/]+)\/reconnect$/.exec(urlPath);
    if (reconnectMatch && req.method === 'POST') {
      const serverId = decodeURIComponent(reconnectMatch[1]);
      const srv = dbHandle.getMcpServer(serverId);
      if (!srv) {
        sendJson(res, 404, { error: 'MCP server not found.' });
        return;
      }
      const view = await mcpManager.connectServer(srv);
      sendJson(res, 200, { server: view });
      return;
    }

    const singleMatch = /^\/api\/mcp\/servers\/([^/]+)$/.exec(urlPath);
    if (singleMatch) {
      const serverId = decodeURIComponent(singleMatch[1]);
      if (req.method === 'PATCH') {
        const body = await readJsonBody(req, 1024 * 1024);
        const updated = dbHandle.updateMcpServer(serverId, body);
        if (!updated) {
          sendJson(res, 404, { error: 'MCP server not found.' });
          return;
        }
        const view = await mcpManager.connectServer(updated);
        sendJson(res, 200, { server: view });
        return;
      }

      if (req.method === 'DELETE') {
        await mcpManager.disconnectServer(serverId);
        const deleted = dbHandle.deleteMcpServer(serverId);
        if (!deleted) {
          sendJson(res, 404, { error: 'MCP server not found.' });
          return;
        }
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    sendJson(res, 404, { error: 'Unknown MCP endpoint.' });
  } catch (err) {
    sendJson(res, 400, {
      error: err instanceof Error ? err.message : 'MCP API error.',
    });
  }
}

async function handleHealthCheck(res) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(`${OLLAMA_HOST}/api/tags`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!response.ok) {
      return sendJson(res, 502, {
        ok: false,
        ollamaHost: OLLAMA_HOST,
        error: `Ollama responded with status ${response.status}`,
      });
    }
    return sendJson(res, 200, { ok: true, ollamaHost: OLLAMA_HOST });
  } catch (err) {
    clearTimeout(timeout);
    return sendJson(res, 503, {
      ok: false,
      ollamaHost: OLLAMA_HOST,
      error: `Cannot connect to Ollama at ${OLLAMA_HOST}`,
      details: err instanceof Error ? err.message : String(err),
    });
  }
}

async function handleRagRequest(req, res, urlPath) {
  try {
    if (req.method === 'GET' && urlPath === '/api/rag/files') {
      const fullUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
      const chatId = fullUrl.searchParams.get('chatId') || '';
      const files = listChatDocuments({ dbHandle, chatId });
      sendJson(res, 200, { files });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/rag/upload') {
      const body = await readJsonBody(req);
      const { chatId, filename, mimeType, contentBase64 } = body;
      if (!contentBase64 || typeof contentBase64 !== 'string') {
        throw new RagError('Missing file data.', 400, 'BAD_REQUEST');
      }
      const buffer = Buffer.from(contentBase64, 'base64');
      const file = await uploadDocument({
        dbHandle,
        ollamaHost: OLLAMA_HOST,
        chatId,
        filename,
        mimeType,
        buffer,
      });
      sendJson(res, 200, { file });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/rag/query') {
      const body = await readJsonBody(req, 1024 * 1024);
      const { chatId, query, topK = 5 } = body;
      const sources = await queryChatDocuments({
        dbHandle,
        ollamaHost: OLLAMA_HOST,
        chatId,
        query,
        topK,
      });
      sendJson(res, 200, { sources });
      return;
    }

    if ((req.method === 'POST' || req.method === 'DELETE') && urlPath === '/api/rag/delete') {
      const body = await readJsonBody(req, 1024 * 1024);
      const result = deleteChatDocument({
        dbHandle,
        chatId: body.chatId,
        fileId: body.fileId,
      });
      if (!body.fileId && body.chatId) {
        deleteChatImages({ imagesRootDir: IMAGES_DIR, chatId: body.chatId });
      }
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 404, { error: 'Unknown RAG endpoint.' });
  } catch (err) {
    if (err instanceof RagError) {
      sendJson(res, err.statusCode, { error: err.message, code: err.code });
      return;
    }
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Internal RAG server error.',
      code: 'RAG_ERROR',
    });
  }
}

async function handleImageRequest(req, res, urlPath) {
  try {
    if (req.method === 'GET' && urlPath === '/api/images/status') {
      const status = await getImageStudioStatus({ dbHandle });
      sendJson(res, 200, status);
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/images/cache') {
      const cacheInfo = inspectHfImageCache({ dbHandle });
      sendJson(res, 200, cacheInfo);
      return;
    }

    if (req.method === 'DELETE' && urlPath === '/api/images/cache/incomplete') {
      const result = clearHfIncompleteShards();
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'DELETE' && urlPath.startsWith('/api/images/cache/')) {
      const repoKey = decodeURIComponent(
        urlPath.slice('/api/images/cache/'.length)
      );
      const result = deleteHfCacheRepo(repoKey);
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/images') {
      const fullUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
      const search = fullUrl.searchParams.get('search') || '';
      const limit = Number(fullUrl.searchParams.get('limit') || 80);
      const offset = Number(fullUrl.searchParams.get('offset') || 0);
      const images = dbHandle.listGeneratedImages({ search, limit, offset });
      sendJson(res, 200, { images });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/images/generate') {
      const body = await readJsonBody(req, 35 * 1024 * 1024);
      await runImageGenerationStream({
        req,
        res,
        body,
        mode: 'generate',
        dataDir: DATA_DIR,
        chatImagesRootDir: IMAGES_DIR,
        dbHandle,
        ollamaHost: OLLAMA_HOST,
      });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/images/edit') {
      const body = await readJsonBody(req, 35 * 1024 * 1024);
      await runImageGenerationStream({
        req,
        res,
        body,
        mode: 'edit',
        dataDir: DATA_DIR,
        chatImagesRootDir: IMAGES_DIR,
        dbHandle,
        ollamaHost: OLLAMA_HOST,
      });
      return;
    }

    if (req.method === 'POST' && urlPath.startsWith('/api/images/cancel/')) {
      const jobId = decodeURIComponent(
        urlPath.slice('/api/images/cancel/'.length)
      );
      const result = cancelActiveJob(jobId);
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'GET' && urlPath.startsWith('/api/images/chain/')) {
      const id = decodeURIComponent(urlPath.slice('/api/images/chain/'.length));
      const chain = dbHandle.getGeneratedImageChain(id);
      sendJson(res, 200, { chain });
      return;
    }

    if (req.method === 'GET' && urlPath.startsWith('/api/images/file/')) {
      const id = decodeURIComponent(urlPath.slice('/api/images/file/'.length));
      const rec = dbHandle.getGeneratedImageRecord(id);
      if (!rec) {
        sendJson(res, 404, { error: 'Generated image not found.' });
        return;
      }
      const safePath = resolveConfinedImagePath(DATA_DIR, rec.file_path);
      if (!fs.existsSync(safePath)) {
        sendJson(res, 404, { error: 'Generated image file missing on disk.' });
        return;
      }
      const ext = path.extname(safePath).toLowerCase();
      const mimeType =
        ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.webp'
          ? 'image/webp'
          : 'image/png';
      const fullUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
      const isDownload = fullUrl.searchParams.get('download') === '1';
      setCorsHeaders(res);
      const headers = {
        'Content-Type': mimeType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      };
      if (isDownload) {
        headers['Content-Disposition'] = `attachment; filename="kora-${id}${ext || '.png'}"`;
      }
      res.writeHead(200, headers);
      fs.createReadStream(safePath).pipe(res);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/images/upload') {
      const body = await readJsonBody(req, 35 * 1024 * 1024);
      const { chatId, filename, mimeType, contentBase64 } = body;
      if (!chatId || !contentBase64) {
        sendJson(res, 400, { error: 'Missing chatId or image payload.' });
        return;
      }
      const saved = saveChatImage({
        imagesRootDir: IMAGES_DIR,
        chatId,
        filename,
        mimeType,
        base64Data: contentBase64,
      });
      sendJson(res, 200, { image: saved });
      return;
    }

    if ((req.method === 'POST' || req.method === 'DELETE') && urlPath === '/api/images/delete') {
      const body = await readJsonBody(req, 1024 * 1024);
      deleteChatImages({
        imagesRootDir: IMAGES_DIR,
        chatId: body.chatId,
        storedName: body.storedName,
      });
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'DELETE' && urlPath.startsWith('/api/images/')) {
      const id = decodeURIComponent(urlPath.slice('/api/images/'.length));
      if (!id || id.includes('/')) {
        sendJson(res, 404, { error: 'Generated image not found.' });
        return;
      }
      const rec = dbHandle.deleteGeneratedImage(id);
      if (!rec) {
        sendJson(res, 404, { error: 'Generated image not found.' });
        return;
      }
      try {
        const safePath = resolveConfinedImagePath(DATA_DIR, rec.file_path);
        if (fs.existsSync(safePath)) {
          fs.unlinkSync(safePath);
        }
      } catch {
        // Ignore file delete errors after DB deletion
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && urlPath.startsWith('/api/images/')) {
      const parts = urlPath.slice('/api/images/'.length).split('/');
      if (parts.length !== 2 || parts[0] === 'file' || parts[0] === 'chain') {
        sendJson(res, 404, { error: 'Image not found.' });
        return;
      }
      const safeChatId = decodeURIComponent(parts[0]);
      const storedName = decodeURIComponent(parts[1]);
      const resolved = resolveChatImageFile({
        imagesRootDir: IMAGES_DIR,
        safeChatId,
        storedName,
      });
      if (!resolved) {
        sendJson(res, 404, { error: 'Image not found.' });
        return;
      }
      setCorsHeaders(res);
      res.writeHead(200, {
        'Content-Type': resolved.mimeType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      fs.createReadStream(resolved.filePath).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Unknown image endpoint.' });
  } catch (err) {
    if (err instanceof RagError || err instanceof ImageGenError) {
      sendJson(res, err.statusCode, { error: err.message, code: err.code });
      return;
    }
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Internal image server error.',
      code: 'IMAGE_ERROR',
    });
  }
}

async function handleTrainingRequest(req, res, urlPath) {
  try {
    if (req.method === 'POST' && urlPath === '/api/training/save') {
      const body = await readJsonBody(req, 5 * 1024 * 1024);
      const result = saveTrainingExample({
        dataDir: DATA_DIR,
        messageId: body.messageId,
        model: body.model,
        messages: body.messages,
      });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'DELETE' && urlPath.startsWith('/api/training/remove/')) {
      const messageId = decodeURIComponent(
        urlPath.slice('/api/training/remove/'.length)
      );
      const result = removeTrainingExample({
        dataDir: DATA_DIR,
        messageId,
      });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/training/list') {
      const result = listTrainingExamples({ dataDir: DATA_DIR });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/training/download') {
      const buf = getTrainingJsonlBuffer({ dataDir: DATA_DIR });
      setCorsHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Content-Disposition': 'attachment; filename="training_data.jsonl"',
        'Content-Length': buf.length,
      });
      res.end(buf);
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/training/export') {
      const { zipBuffer } = exportTrainingSplitZip({ dataDir: DATA_DIR });
      setCorsHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="kora-lora-split.zip"',
        'Content-Length': zipBuffer.length,
      });
      res.end(zipBuffer);
      return;
    }

    sendJson(res, 404, { error: 'Unknown training endpoint.' });
  } catch (err) {
    sendJson(res, 400, {
      error: err instanceof Error ? err.message : 'Training dataset error.',
    });
  }
}

async function handleSqliteApi(req, res, urlPath) {
  try {
    // Chats & Messages
    if (req.method === 'GET' && urlPath === '/api/chats') {
      const chats = dbHandle.listChats({ includeMessages: true });
      sendJson(res, 200, { chats });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/chats') {
      const body = await readJsonBody(req, 10 * 1024 * 1024);
      const chat = dbHandle.createChat(body);
      sendJson(res, 201, { chat });
      return;
    }

    const chatMessagesPatchMatch = /^\/api\/chats\/([^/]+)\/messages\/([^/]+)$/.exec(urlPath);
    if (chatMessagesPatchMatch) {
      const chatId = decodeURIComponent(chatMessagesPatchMatch[1]);
      const messageId = decodeURIComponent(chatMessagesPatchMatch[2]);
      if (req.method === 'PATCH') {
        const body = await readJsonBody(req, 2 * 1024 * 1024);
        const ok = dbHandle.updateSingleMessage(chatId, messageId, body);
        if (!ok) {
          sendJson(res, 404, { error: 'Message not found.' });
          return;
        }
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    const chatMessagesMatch = /^\/api\/chats\/([^/]+)\/messages$/.exec(urlPath);
    if (chatMessagesMatch) {
      const chatId = decodeURIComponent(chatMessagesMatch[1]);
      if (req.method === 'GET') {
        const messages = dbHandle.getChatMessages(chatId);
        sendJson(res, 200, { messages });
        return;
      }
      if (req.method === 'POST') {
        const body = await readJsonBody(req, 10 * 1024 * 1024);
        const messages = dbHandle.appendMessages(
          chatId,
          Array.isArray(body.messages) ? body.messages : [],
          body.model
        );
        sendJson(res, 200, { messages });
        return;
      }
      if (req.method === 'PUT') {
        const body = await readJsonBody(req, 10 * 1024 * 1024);
        const messages = dbHandle.replaceChatMessages(
          chatId,
          Array.isArray(body.messages) ? body.messages : [],
          body.model
        );
        sendJson(res, 200, { messages });
        return;
      }
    }

    const singleChatMatch = /^\/api\/chats\/([^/]+)$/.exec(urlPath);
    if (singleChatMatch) {
      const chatId = decodeURIComponent(singleChatMatch[1]);
      if (req.method === 'GET') {
        const chat = dbHandle.getChatById(chatId);
        if (!chat) {
          sendJson(res, 404, { error: 'Chat not found.' });
          return;
        }
        sendJson(res, 200, { chat });
        return;
      }
      if (req.method === 'PATCH') {
        const body = await readJsonBody(req, 1024 * 1024);
        const chat = dbHandle.updateChat(chatId, body);
        if (!chat) {
          sendJson(res, 404, { error: 'Chat not found.' });
          return;
        }
        sendJson(res, 200, { chat });
        return;
      }
      if (req.method === 'DELETE') {
        dbHandle.deleteChat(chatId);
        deleteChatImages({ imagesRootDir: IMAGES_DIR, chatId });
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    // Search
    if (req.method === 'GET' && urlPath === '/api/search') {
      const fullUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
      const q = fullUrl.searchParams.get('q') || '';
      const results = dbHandle.searchChatsAndMessages(q);
      sendJson(res, 200, { results });
      return;
    }

    // Settings
    if (req.method === 'GET' && urlPath === '/api/settings') {
      const raw = dbHandle.getSettings();
      sendJson(res, 200, {
        settings: {
          ...raw,
          geminiApiKey: '',
          geminiKeyConfigured: Boolean(
            (typeof raw.geminiApiKey === 'string' && raw.geminiApiKey.trim()) ||
              (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim())
          ),
        },
      });
      return;
    }

    if (req.method === 'PUT' && urlPath === '/api/settings') {
      const body = await readJsonBody(req, 1024 * 1024);
      const patch = body && typeof body === 'object' ? { ...body } : {};
      const clearGemini = patch.clearGeminiApiKey === true;
      delete patch.clearGeminiApiKey;
      delete patch.geminiKeyConfigured;
      if (clearGemini) {
        patch.geminiApiKey = '';
      } else if (typeof patch.geminiApiKey === 'string' && patch.geminiApiKey.trim() === '') {
        delete patch.geminiApiKey;
      }
      const raw = dbHandle.putSettings(patch);
      sendJson(res, 200, {
        settings: {
          ...raw,
          geminiApiKey: '',
          geminiKeyConfigured: Boolean(
            (typeof raw.geminiApiKey === 'string' && raw.geminiApiKey.trim()) ||
              (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim())
          ),
        },
      });
      return;
    }

    // Memories
    if (req.method === 'GET' && urlPath === '/api/memories') {
      sendJson(res, 200, {
        memories: dbHandle.listMemories(),
        promptBlock: dbHandle.getEnabledMemoriesBlock(),
      });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/memories') {
      const body = await readJsonBody(req, 1024 * 1024);
      const memory = dbHandle.createMemory(body);
      sendJson(res, 201, { memory });
      return;
    }

    const singleMemoryMatch = /^\/api\/memories\/([^/]+)$/.exec(urlPath);
    if (singleMemoryMatch) {
      const memId = decodeURIComponent(singleMemoryMatch[1]);
      if (req.method === 'PATCH') {
        const body = await readJsonBody(req, 1024 * 1024);
        const memory = dbHandle.updateMemory(memId, body);
        if (!memory) {
          sendJson(res, 404, { error: 'Memory not found.' });
          return;
        }
        sendJson(res, 200, { memory });
        return;
      }
      if (req.method === 'DELETE') {
        dbHandle.deleteMemory(memId);
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    // Migration
    if (req.method === 'POST' && urlPath === '/api/migrate') {
      const body = await readJsonBody(req, 35 * 1024 * 1024);
      const result = dbHandle.migrateLegacyData({
        chats: Array.isArray(body.chats) ? body.chats : [],
        settings: body.settings && typeof body.settings === 'object' ? body.settings : {},
        legacyRagDir: RAG_DIR,
      });
      sendJson(res, 200, result);
      return;
    }

    // Backups & DB Stats
    if (req.method === 'GET' && urlPath === '/api/backup/info') {
      sendJson(res, 200, {
        dbSizeBytes: dbHandle.getDbSizeBytes(),
        vecEnabled: dbHandle.vecEnabled,
      });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/backup/download') {
      const today = new Date().toISOString().slice(0, 10);
      const tempPath = path.join(
        os.tmpdir(),
        `kora-backup-${crypto.randomUUID()}.db`
      );
      try {
        dbHandle.createVacuumBackup(tempPath);
        const buf = fs.readFileSync(tempPath);
        setCorsHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="kora-backup-${today}.db"`,
          'Content-Length': buf.length,
        });
        res.end(buf);
      } finally {
        if (fs.existsSync(tempPath)) {
          fs.unlinkSync(tempPath);
        }
      }
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/backup/export-json') {
      const today = new Date().toISOString().slice(0, 10);
      const payload = JSON.stringify(dbHandle.exportJsonBackup(), null, 2);
      const buf = Buffer.from(payload, 'utf8');
      setCorsHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="kora-export-${today}.json"`,
        'Content-Length': buf.length,
      });
      res.end(buf);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/backup/import-json') {
      const body = await readJsonBody(req, 35 * 1024 * 1024);
      const result = dbHandle.importJsonBackup(body);
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 404, { error: 'Unknown API endpoint.' });
  } catch (err) {
    if (err instanceof RagError) {
      sendJson(res, err.statusCode, { error: err.message, code: err.code });
      return;
    }
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Database error.',
    });
  }
}

function serveStatic(req, res) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Kora API proxy running. Run "npm run build" or use Vite dev server on port 5173.');
    return;
  }

  const reqPath = (req.url || '/').split('?')[0];
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal server error');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  });
}

function readBinaryBody(req, maxBytes = MAX_WAV_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        req.destroy();
        reject(new VoiceError('Audio payload exceeds maximum allowed size (15 MB).', 413, 'AUDIO_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      reject(new VoiceError(err.message, 400, 'REQUEST_ERROR'));
    });
  });
}

async function handleVoiceApi(req, res, urlPath) {
  try {
    if (req.method === 'GET' && urlPath === '/api/voice/status') {
      const configuredModelPath = dbHandle.getSettings().voiceSttModelPath;
      const status = await getVoiceStatus({ configuredModelPath });
      sendJson(res, 200, status);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/voice/kokoro/init') {
      const result = await initKokoroEngine();
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/voice/transcribe') {
      const fullUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      let wavBuffer;
      let requestedModelPath = fullUrl.searchParams.get('modelPath') || '';

      if (contentType.includes('application/json')) {
        const body = await readJsonBody(req, 22 * 1024 * 1024);
        if (typeof body.modelPath === 'string' && body.modelPath.trim()) {
          requestedModelPath = body.modelPath.trim();
        }
        const b64 = typeof body.wavBase64 === 'string' ? body.wavBase64 : '';
        if (!b64) {
          throw new VoiceError('Missing wavBase64 field.', 400, 'EMPTY_AUDIO');
        }
        wavBuffer = Buffer.from(b64, 'base64');
      } else if (contentType.includes('multipart/form-data')) {
        const raw = await readBinaryBody(req, MAX_WAV_BYTES + 256 * 1024);
        const boundaryMatch = /boundary=([^\s;]+)/i.exec(contentType);
        if (!boundaryMatch) {
          throw new VoiceError('Invalid multipart boundary.', 400, 'INVALID_MULTIPART');
        }
        const boundaryBuf = Buffer.from(`--${boundaryMatch[1]}`);
        const headerEndSeq = Buffer.from('\r\n\r\n');
        let cursor = raw.indexOf(boundaryBuf);
        while (cursor !== -1) {
          const partStart = cursor + boundaryBuf.length;
          if (raw.subarray(partStart, partStart + 2).toString('utf8') === '--') break;
          const nextBoundary = raw.indexOf(boundaryBuf, partStart);
          if (nextBoundary === -1) break;
          const part = raw.subarray(partStart + 2, nextBoundary - 2);
          const hdrEnd = part.indexOf(headerEndSeq);
          if (hdrEnd !== -1) {
            const headersStr = part.subarray(0, hdrEnd).toString('utf8');
            const bodyPart = part.subarray(hdrEnd + 4);
            if (headersStr.includes('name="modelPath"')) {
              requestedModelPath = bodyPart.toString('utf8').trim();
            } else if (headersStr.includes('filename=') || headersStr.includes('name="audio"')) {
              wavBuffer = bodyPart;
            }
          }
          cursor = nextBoundary;
        }
        if (!wavBuffer) {
          throw new VoiceError('No audio file found in multipart payload.', 400, 'EMPTY_AUDIO');
        }
      } else {
        wavBuffer = await readBinaryBody(req, MAX_WAV_BYTES);
      }

      const activeModelPath =
        requestedModelPath || dbHandle.getSettings().voiceSttModelPath;
      const result = await transcribeAudioBuffer({
        wavBuffer,
        modelPath: activeModelPath,
      });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/voice/speak') {
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      const settings = dbHandle.getSettings();
      const text = typeof body.text === 'string' ? body.text : '';
      const engine =
        body.engine === 'kokoro' || body.engine === 'macos'
          ? body.engine
          : settings.voiceTtsEngine || 'macos';
      const voice =
        typeof body.voice === 'string' ? body.voice : settings.voiceTtsVoice || '';
      const speed =
        typeof body.speed === 'number'
          ? body.speed
          : Number(settings.voiceTtsSpeed) || 1.0;

      const { wavBuffer, engineUsed, fallbackFrom } = await synthesizeSpeech({
        text,
        engine,
        voice,
        speed,
      });

      setCorsHeaders(res);
      res.setHeader('Access-Control-Expose-Headers', 'X-Kora-TTS-Fallback, X-Kora-TTS-Engine');
      const headers = {
        'Content-Type': 'audio/wav',
        'Content-Length': wavBuffer.length,
        'Cache-Control': 'no-store',
        'X-Kora-TTS-Engine': engineUsed,
      };
      if (fallbackFrom) {
        headers['X-Kora-TTS-Fallback'] = engineUsed;
      }
      res.writeHead(200, headers);
      res.end(wavBuffer);
      return;
    }

    sendJson(res, 404, { error: 'Unknown voice endpoint.' });
  } catch (err) {
    if (err instanceof VoiceError) {
      sendJson(res, err.statusCode, {
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      });
      return;
    }
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Voice server error.',
      code: 'VOICE_ERROR',
    });
  }
}

async function handleSystemApi(req, res, urlPath) {
  try {
    if (req.method === 'GET' && urlPath === '/api/system/dependencies') {
      const deps = await inspectSystemDependencies({
        dbHandle,
        ollamaHost: OLLAMA_HOST,
        dataDir: DATA_DIR,
      });
      sendJson(res, 200, deps);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/system/pull-ollama') {
      const body = await readJsonBody(req, 64 * 1024);
      setCorsHeaders(res);
      await streamOllamaModelPull({
        req,
        res,
        ollamaHost: OLLAMA_HOST,
        modelName: body?.name || body?.model || 'gemma4:e4b',
      });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/system/check-update') {
      const fullUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
      const force = fullUrl.searchParams.get('force') === '1';
      const result = await checkForUpdates({ rootDir: ROOT_DIR, force });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/system/backup/export') {
      const body = await readJsonBody(req, 64 * 1024).catch(() => ({}));
      const includeSecrets = Boolean(body?.includeSecrets);
      const { zipPath, filename, cleanup } = await createFullBackupZip({
        dbHandle,
        dataDir: DATA_DIR,
        includeSecrets,
      });
      const stat = fs.statSync(zipPath);
      setCorsHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': stat.size,
      });
      const stream = fs.createReadStream(zipPath);
      stream.on('close', cleanup);
      stream.on('error', () => {
        cleanup();
        if (!res.writableEnded) res.end();
      });
      res.on('close', cleanup);
      stream.pipe(res);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/system/backup/import') {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      let zipBuffer;
      if (contentType.includes('application/json')) {
        const body = await readJsonBody(req, 250 * 1024 * 1024);
        if (!body?.contentBase64 || typeof body.contentBase64 !== 'string') {
          sendJson(res, 400, { error: 'Missing contentBase64 zip payload.' });
          return;
        }
        zipBuffer = Buffer.from(body.contentBase64, 'base64');
      } else {
        zipBuffer = await readBinaryBody(req, 250 * 1024 * 1024);
      }
      const result = await validateAndRestoreBackupZip({
        zipBuffer,
        dataDir: DATA_DIR,
        dbHandle,
      });
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 404, { error: 'Unknown system endpoint.' });
  } catch (err) {
    sendJson(res, 400, {
      error: err instanceof Error ? err.message : 'System API error.',
    });
  }
}

async function handleConversationsExport(req, res, urlPath) {
  const match = /^\/api\/conversations\/([^/]+)\/export$/.exec(urlPath);
  if (!match || req.method !== 'GET') {
    sendJson(res, 404, { error: 'Conversation export endpoint not found.' });
    return;
  }
  const chatId = decodeURIComponent(match[1]);
  const chat = dbHandle.getChatById(chatId);
  if (!chat) {
    sendJson(res, 404, { error: 'Conversation not found.' });
    return;
  }
  const md = formatConversationAsMarkdown(chat);
  const buf = Buffer.from(md, 'utf8');
  const filename = `${slugifyFilename(chat.title)}.md`;
  setCorsHeaders(res);
  res.writeHead(200, {
    'Content-Type': 'text/markdown; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': buf.length,
  });
  res.end(buf);
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'OPTIONS' && urlPath.startsWith('/api/')) {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/health') {
    handleHealthCheck(res);
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/tags') {
    proxyToOllama(req, res, '/api/tags', { headerTimeoutMs: 5000 });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/show') {
    proxyToOllama(req, res, '/api/show', { headerTimeoutMs: 10000 });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/chat') {
    void handleChatEndpoint(req, res);
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/generate') {
    proxyToOllama(req, res, '/api/generate', { headerTimeoutMs: 60000 });
    return;
  }

  if (urlPath.startsWith('/api/tools/')) {
    void handleToolsApi(req, res, urlPath);
    return;
  }

  if (urlPath.startsWith('/api/mcp/')) {
    void handleMcpApi(req, res, urlPath);
    return;
  }

  if (urlPath.startsWith('/api/voice/')) {
    void handleVoiceApi(req, res, urlPath);
    return;
  }

  if (urlPath.startsWith('/api/rag/')) {
    void handleRagRequest(req, res, urlPath);
    return;
  }

  if (urlPath === '/api/images' || urlPath.startsWith('/api/images/')) {
    void handleImageRequest(req, res, urlPath);
    return;
  }

  if (urlPath.startsWith('/api/training/')) {
    void handleTrainingRequest(req, res, urlPath);
    return;
  }

  if (urlPath.startsWith('/api/system/')) {
    void handleSystemApi(req, res, urlPath);
    return;
  }

  if (urlPath.startsWith('/api/conversations/')) {
    void handleConversationsExport(req, res, urlPath);
    return;
  }

  if (urlPath.startsWith('/api/')) {
    void handleSqliteApi(req, res, urlPath);
    return;
  }

  serveStatic(req, res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Kora local proxy listening on http://localhost:${PORT} -> ${OLLAMA_HOST}`);
});

let shuttingDown = false;
async function shutdownGracefully(signalName) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[kora] Received ${signalName}, closing MCP connections...`);
  try {
    cancelActiveJob();
  } catch {
    // Ignore active image job cancel errors on shutdown
  }
  try {
    await mcpManager.closeAll();
  } catch {
    // Ignore MCP close errors on shutdown
  }
  try {
    dbHandle.db.close();
  } catch {
    // Ignore SQLite close errors
  }
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2500).unref();
}

process.on('SIGINT', () => {
  void shutdownGracefully('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdownGracefully('SIGTERM');
});
