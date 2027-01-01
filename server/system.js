import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { getBinarySearchDirs, getHfHubCacheDir, resolveMfluxBinary } from './imageGen.js';

const execFileAsync = promisify(execFile);

const SAFE_MODEL_NAME_RE = /^[a-zA-Z0-9._:/-]+$/;
const RECOMMENDED_OLLAMA_MODEL = 'gemma4:e4b';

export function resolveBinaryInStandardPaths(binaryName) {
  return resolveMfluxBinary(binaryName);
}

function getFreeDiskSpaceBytes(targetPath) {
  try {
    let checkPath = path.resolve(targetPath);
    while (!fs.existsSync(checkPath) && checkPath !== path.dirname(checkPath)) {
      checkPath = path.dirname(checkPath);
    }
    const stat = fs.statfsSync(checkPath);
    return Number(stat.bavail) * Number(stat.bsize);
  } catch {
    return null;
  }
}

function hasFlux2KleinWeights() {
  const hubDir = getHfHubCacheDir();
  if (!fs.existsSync(hubDir)) return false;
  try {
    const entries = fs.readdirSync(hubDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (/flux2[-_]?klein/i.test(entry.name)) {
        const snapshotsDir = path.join(hubDir, entry.name, 'snapshots');
        if (fs.existsSync(snapshotsDir)) {
          const snaps = fs.readdirSync(snapshotsDir);
          if (snaps.length > 0) return true;
        }
      }
    }
  } catch {
    // Ignore permission or IO errors
  }
  return false;
}

function hasWhisperModel(configuredPath) {
  const candidates = [];
  if (typeof configuredPath === 'string' && configuredPath.trim()) {
    const expanded = configuredPath.startsWith('~/')
      ? path.join(os.homedir(), configuredPath.slice(2))
      : configuredPath;
    candidates.push(expanded);
  }
  const modelsDir = path.join(os.homedir(), '.kora', 'models');
  if (fs.existsSync(modelsDir)) {
    try {
      for (const f of fs.readdirSync(modelsDir)) {
        if (f.startsWith('ggml-') && f.endsWith('.bin')) {
          candidates.push(path.join(modelsDir, f));
        }
      }
    } catch {
      // Ignore
    }
  }
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).size > 0) {
        return { found: true, path: p };
      }
    } catch {
      // Ignore
    }
  }
  return { found: false, path: null };
}

async function detectBinaryVersion(binaryPath, args = ['--version']) {
  if (!binaryPath) return null;
  try {
    const { stdout, stderr } = await execFileAsync(binaryPath, args, {
      timeout: 3500,
      env: { ...process.env, PATH: getBinarySearchDirs().join(path.delimiter) },
    });
    const combined = `${stdout}\n${stderr}`.trim();
    const firstLine = combined.split(/\r?\n/)[0] || '';
    const match = /(\d+\.\d+(?:\.\d+)?(?:[-+][a-zA-Z0-9._-]+)?)/.exec(firstLine);
    return match ? match[1] : firstLine.slice(0, 64) || null;
  } catch {
    return null;
  }
}

async function detectMfluxVersionForSystem() {
  const uvPath = resolveBinaryInStandardPaths('uv');
  if (uvPath) {
    try {
      const { stdout } = await execFileAsync(uvPath, ['tool', 'list'], {
        timeout: 4000,
        env: { ...process.env, PATH: getBinarySearchDirs().join(path.delimiter) },
      });
      const match = /^mflux\s+v?([^\s]+)/m.exec(stdout);
      if (match) return match[1];
    } catch {
      // Fall through
    }
  }
  const flux2Path = resolveBinaryInStandardPaths('mflux-generate-flux2');
  if (flux2Path) {
    try {
      const resolvedBin = fs.realpathSync(flux2Path);
      const venvRoot = path.dirname(path.dirname(resolvedBin));
      const pythonBin = path.join(venvRoot, 'bin', 'python');
      if (fs.existsSync(pythonBin)) {
        const { stdout } = await execFileAsync(
          pythonBin,
          ['-c', 'import importlib.metadata as m; print(m.version("mflux"))'],
          { timeout: 4000 }
        );
        const ver = stdout.trim();
        if (ver) return ver;
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

export async function inspectSystemDependencies({
  dbHandle,
  ollamaHost = 'http://localhost:11434',
  dataDir = path.join(os.homedir(), '.kora'),
}) {
  const settings = dbHandle.getSettings();
  const totalRamBytes = os.totalmem();
  const totalRamGb = Math.round(totalRamBytes / (1024 * 1024 * 1024));
  const isAppleSilicon = process.platform === 'darwin' && process.arch === 'arm64';
  const homeFreeBytes = getFreeDiskSpaceBytes(os.homedir());
  const dataFreeBytes = getFreeDiskSpaceBytes(dataDir);
  const effectiveFreeBytes =
    homeFreeBytes !== null && dataFreeBytes !== null
      ? Math.min(homeFreeBytes, dataFreeBytes)
      : dataFreeBytes ?? homeFreeBytes;
  const lowDiskSpace =
    effectiveFreeBytes !== null && effectiveFreeBytes < 15 * 1024 * 1024 * 1024;

  // Ollama checks
  const ollamaPath = resolveBinaryInStandardPaths('ollama');
  const ollamaVersion = ollamaPath ? await detectBinaryVersion(ollamaPath, ['--version']) : null;
  let ollamaReachable = false;
  let installedModels = [];
  try {
    const resp = await fetch(`${ollamaHost}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    });
    if (resp.ok) {
      ollamaReachable = true;
      const data = await resp.json();
      if (Array.isArray(data?.models)) {
        installedModels = data.models
          .map((m) => (typeof m?.name === 'string' ? m.name : ''))
          .filter(Boolean);
      }
    }
  } catch {
    ollamaReachable = false;
  }

  const configuredDefault =
    typeof settings.selectedModel === 'string' && settings.selectedModel.trim()
      ? settings.selectedModel.trim()
      : RECOMMENDED_OLLAMA_MODEL;

  const hasRecommendedModel = installedModels.some(
    (m) =>
      m === RECOMMENDED_OLLAMA_MODEL ||
      m.startsWith(`${RECOMMENDED_OLLAMA_MODEL}:`) ||
      m === configuredDefault
  );

  // whisper.cpp checks
  const whisperCliPath =
    resolveBinaryInStandardPaths('whisper-cli') ||
    resolveBinaryInStandardPaths('whisper-cpp');
  const whisperModel = hasWhisperModel(settings.voiceSttModelPath);

  // mflux checks
  const flux2Path = resolveBinaryInStandardPaths('mflux-generate-flux2');
  const flux2EditPath = resolveBinaryInStandardPaths('mflux-generate-flux2-edit');
  const mfluxInstalled = Boolean(flux2Path || flux2EditPath);
  const mfluxVersion = mfluxInstalled ? await detectMfluxVersionForSystem() : null;
  const flux2WeightsCached = hasFlux2KleinWeights();

  return {
    hardware: {
      platform: process.platform,
      arch: process.arch,
      isAppleSilicon,
      totalRamGb,
      homeFreeBytes,
      dataFreeBytes,
      lowDiskSpace,
      dataDir,
    },
    ollama: {
      installed: Boolean(ollamaPath),
      binaryPath: ollamaPath,
      version: ollamaVersion,
      host: ollamaHost,
      reachable: ollamaReachable,
      installedModels,
      recommendedModel: RECOMMENDED_OLLAMA_MODEL,
      hasRecommendedModel,
    },
    whisper: {
      installed: Boolean(whisperCliPath),
      binaryPath: whisperCliPath,
      modelFound: whisperModel.found,
      modelPath: whisperModel.path,
    },
    mflux: {
      installed: mfluxInstalled,
      flux2Path,
      flux2EditPath,
      version: mfluxVersion,
      flux2WeightsCached,
      recommendSmallEncoders: totalRamGb > 0 && totalRamGb <= 18,
    },
    setupWizardDismissed: Boolean(settings.setupWizardDismissed),
    autoCheckUpdates: Boolean(settings.autoCheckUpdates),
  };
}

export function validateOllamaModelName(modelName) {
  const trimmed = typeof modelName === 'string' ? modelName.trim() : '';
  if (!trimmed || trimmed.length > 128) return null;
  if (!SAFE_MODEL_NAME_RE.test(trimmed)) return null;
  if (trimmed.startsWith('-') || trimmed.includes('..')) return null;
  return trimmed;
}

export async function streamOllamaModelPull({
  req,
  res,
  ollamaHost = 'http://localhost:11434',
  modelName,
}) {
  const safeName = validateOllamaModelName(modelName);
  if (!safeName) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: 'Invalid model name. Only letters, numbers, ".", "_", ":", "/", and "-" are allowed.',
      })
    );
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });

  const sendSse = (payload) => {
    if (!res.writableEnded && !res.destroyed) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) {
      controller.abort();
    }
  };
  req.on('close', onClose);

  try {
    sendSse({ status: 'starting', model: safeName, percent: 0 });
    const upstream = await fetch(`${ollamaHost}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: safeName, stream: true }),
      signal: controller.signal,
    });

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      sendSse({
        status: 'error',
        error: errText || `Ollama pull failed with HTTP ${upstream.status}.`,
      });
      return;
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const evt = JSON.parse(line);
          if (evt.error) {
            sendSse({ status: 'error', error: String(evt.error) });
            return;
          }
          const completed = Number.isFinite(evt.completed) ? evt.completed : undefined;
          const total = Number.isFinite(evt.total) && evt.total > 0 ? evt.total : undefined;
          const percent =
            completed !== undefined && total !== undefined
              ? Math.min(100, Math.round((completed / total) * 100))
              : undefined;
          sendSse({
            status: String(evt.status || 'pulling'),
            digest: typeof evt.digest === 'string' ? evt.digest : undefined,
            completed,
            total,
            percent,
          });
        } catch {
          // Skip malformed chunk
        }
      }
    }

    sendSse({ status: 'success', model: safeName, percent: 100 });
  } catch (err) {
    if (controller.signal.aborted) {
      sendSse({ status: 'cancelled', model: safeName });
    } else {
      sendSse({
        status: 'error',
        error:
          err instanceof Error
            ? err.message
            : 'Unable to reach local Ollama server to pull model.',
      });
    }
  } finally {
    req.off('close', onClose);
    if (!res.writableEnded) {
      res.end();
    }
  }
}
