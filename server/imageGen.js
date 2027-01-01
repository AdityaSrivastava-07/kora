import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { stripBase64Prefix } from './images.js';

const execFileAsync = promisify(execFile);

export class ImageGenError extends Error {
  constructor(message, statusCode = 400, code = 'IMAGE_GEN_ERROR') {
    super(message);
    this.name = 'ImageGenError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const IMAGE_MODEL_SPECS = {
  'flux2-klein-4b': {
    id: 'flux2-klein-4b',
    label: 'FLUX.2 Klein 4B (Q4)',
    generateBinary: 'mflux-generate-flux2',
    editBinary: 'mflux-generate-flux2-edit',
    defaultSteps: 4,
    guidance: 1.0,
    supportsEdit: true,
    supportsSmallTextEncoder: true,
    supportsSmallDecoder: true,
    supportsVaeTile: true,
    supportsLowRam: true,
    minRamGb: 16,
    note: 'Default for 16 GB Apple Silicon (~4.7 GB Q4)',
  },
  'z-image-turbo': {
    id: 'z-image-turbo',
    label: 'Z-Image Turbo (6B)',
    generateBinary: 'mflux-generate-z-image-turbo',
    editBinary: null,
    defaultSteps: 9,
    guidance: null,
    supportsEdit: false,
    supportsSmallTextEncoder: true,
    supportsSmallDecoder: false,
    supportsVaeTile: false,
    supportsLowRam: true,
    minRamGb: 16,
    note: 'Fast 6B text-to-image model (~5-7 GB)',
  },
  'flux3-image-klein': {
    id: 'flux3-image-klein',
    label: 'FLUX 3 Image Klein',
    generateBinary: 'mflux-generate-flux3',
    editBinary: 'mflux-generate-flux3-edit',
    defaultSteps: 16,
    guidance: null,
    supportsEdit: true,
    supportsSmallTextEncoder: false,
    supportsSmallDecoder: false,
    supportsVaeTile: false,
    supportsLowRam: true,
    minRamGb: 24,
    note: 'High-fidelity FLUX 3 (requires 24 GB+ RAM)',
  },
};

const QUALITY_DIMENSIONS = {
  draft: {
    '1:1': [512, 512],
    '16:9': [688, 384],
    '9:16': [384, 688],
    '4:3': [592, 448],
    '3:4': [448, 592],
  },
  balanced: {
    '1:1': [768, 768],
    '16:9': [960, 544],
    '9:16': [544, 960],
    '4:3': [896, 672],
    '3:4': [672, 896],
  },
  sharp: {
    '1:1': [1024, 1024],
    '16:9': [1280, 720],
    '9:16': [720, 1280],
    '4:3': [1152, 864],
    '3:4': [864, 1152],
  },
};

const GEMINI_ASPECT_RATIOS = new Set(['1:1', '16:9', '9:16', '4:3', '3:4']);
const GEMINI_IMAGE_SIZES = new Set(['1K', '2K']);
const ALLOWED_REF_MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
};

let activeJob = null;
let cachedMfluxVersion = null;
let cachedMfluxVersionCheckedAt = 0;

export function getImagesStorageDir(dataDir) {
  return path.join(dataDir, 'images');
}

export function ensureImageDirs(dataDir) {
  const imagesDir = getImagesStorageDir(dataDir);
  const refsDir = path.join(imagesDir, 'refs');
  const tmpDir = path.join(imagesDir, 'tmp');
  fs.mkdirSync(imagesDir, { recursive: true });
  fs.mkdirSync(refsDir, { recursive: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  return { imagesDir, refsDir, tmpDir };
}

export function resolveConfinedImagePath(dataDir, candidatePath) {
  if (!candidatePath || typeof candidatePath !== 'string') {
    throw new ImageGenError('Invalid image file path.', 400, 'INVALID_PATH');
  }
  const imagesDir = getImagesStorageDir(dataDir);
  fs.mkdirSync(imagesDir, { recursive: true });
  const rootReal = fs.realpathSync(imagesDir);
  const resolvedCandidate = path.resolve(candidatePath);
  const targetReal = fs.existsSync(resolvedCandidate)
    ? fs.realpathSync(resolvedCandidate)
    : resolvedCandidate;

  if (
    targetReal !== rootReal &&
    !targetReal.startsWith(`${rootReal}${path.sep}`)
  ) {
    throw new ImageGenError(
      'Image path escapes managed storage directory.',
      403,
      'PATH_CONFINEMENT_VIOLATION'
    );
  }
  return targetReal;
}

export function getBinarySearchDirs() {
  const envPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const dirs = [
    path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...envPath,
  ];
  return Array.from(new Set(dirs));
}

export function resolveMfluxBinary(binaryName) {
  if (!binaryName) return null;
  for (const dir of getBinarySearchDirs()) {
    const candidate = path.join(dir, binaryName);
    try {
      if (fs.existsSync(candidate)) {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      }
    } catch {
      // Continue searching
    }
  }
  return null;
}

async function detectMfluxVersion() {
  const now = Date.now();
  if (cachedMfluxVersion !== null && now - cachedMfluxVersionCheckedAt < 60_000) {
    return cachedMfluxVersion;
  }

  const uvPath = resolveMfluxBinary('uv');
  if (uvPath) {
    try {
      const { stdout } = await execFileAsync(uvPath, ['tool', 'list'], {
        timeout: 4000,
      });
      const match = /^mflux\s+v?([^\s]+)/m.exec(stdout);
      if (match) {
        cachedMfluxVersion = match[1];
        cachedMfluxVersionCheckedAt = now;
        return cachedMfluxVersion;
      }
    } catch {
      // Fall through
    }
  }

  const flux2Path = resolveMfluxBinary('mflux-generate-flux2');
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
        if (ver) {
          cachedMfluxVersion = ver;
          cachedMfluxVersionCheckedAt = now;
          return cachedMfluxVersion;
        }
      }
    } catch {
      // Ignore
    }
  }

  cachedMfluxVersion = null;
  cachedMfluxVersionCheckedAt = now;
  return null;
}

export async function getImageStudioStatus({ dbHandle }) {
  const settings = dbHandle.getSettings();
  const binaries = {
    'mflux-generate-flux2': resolveMfluxBinary('mflux-generate-flux2'),
    'mflux-generate-flux2-edit': resolveMfluxBinary('mflux-generate-flux2-edit'),
    'mflux-generate-z-image-turbo': resolveMfluxBinary('mflux-generate-z-image-turbo'),
    'mflux-generate-flux3': resolveMfluxBinary('mflux-generate-flux3'),
    'mflux-generate-flux3-edit': resolveMfluxBinary('mflux-generate-flux3-edit'),
  };

  const mfluxInstalled = Boolean(
    binaries['mflux-generate-flux2'] ||
      binaries['mflux-generate-z-image-turbo'] ||
      binaries['mflux-generate-flux3']
  );
  const mfluxVersion = mfluxInstalled ? await detectMfluxVersion() : null;
  const totalRamGb = Math.round(os.totalmem() / (1024 * 1024 * 1024));
  const isAppleSilicon = process.platform === 'darwin' && process.arch === 'arm64';
  const geminiConfigured = Boolean(
    (typeof settings.geminiApiKey === 'string' && settings.geminiApiKey.trim()) ||
      (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim())
  );

  return {
    mfluxInstalled,
    mfluxVersion,
    isAppleSilicon,
    totalRamGb,
    binaries: Object.fromEntries(
      Object.entries(binaries).map(([k, v]) => [k, Boolean(v)])
    ),
    models: Object.values(IMAGE_MODEL_SPECS).map((spec) => ({
      ...spec,
      generateAvailable: Boolean(binaries[spec.generateBinary]),
      editAvailable: Boolean(spec.editBinary && binaries[spec.editBinary]),
    })),
    geminiConfigured,
    activeJob: activeJob
      ? {
          jobId: activeJob.jobId,
          stage: activeJob.stage,
          startedAt: activeJob.startedAt,
        }
      : null,
  };
}

export function resolveDimensions({ qualityPreset = 'balanced', aspectRatio = '1:1', width, height }) {
  if (Number.isFinite(width) && Number.isFinite(height) && width >= 256 && height >= 256) {
    const snap = (n) => Math.max(256, Math.min(2048, Math.round(n / 16) * 16));
    return { width: snap(width), height: snap(height) };
  }
  const q = QUALITY_DIMENSIONS[qualityPreset] || QUALITY_DIMENSIONS.balanced;
  const pair = q[aspectRatio] || q['1:1'];
  return { width: pair[0], height: pair[1] };
}

export function resolveModelSpecAndName(requestedModel, requestedBaseModel) {
  const trimmedModel = typeof requestedModel === 'string' ? requestedModel.trim() : '';
  if (!trimmedModel || trimmedModel === 'mflux-community/flux2-klein-4b-mflux-q4') {
    return {
      spec: IMAGE_MODEL_SPECS['flux2-klein-4b'],
      cliModel: 'mflux-community/flux2-klein-4b-mflux-q4',
      cliBaseModel: 'flux2-klein-4b',
      displayModel: 'flux2-klein-4b-q4',
    };
  }
  if (trimmedModel === 'flux2-klein-4b') {
    return {
      spec: IMAGE_MODEL_SPECS['flux2-klein-4b'],
      cliModel: 'flux2-klein-4b',
      cliBaseModel: null,
      displayModel: 'flux2-klein-4b',
    };
  }
  if (IMAGE_MODEL_SPECS[trimmedModel]) {
    return {
      spec: IMAGE_MODEL_SPECS[trimmedModel],
      cliModel: trimmedModel,
      cliBaseModel: null,
      displayModel: trimmedModel,
    };
  }

  const baseKey =
    typeof requestedBaseModel === 'string' && IMAGE_MODEL_SPECS[requestedBaseModel.trim()]
      ? requestedBaseModel.trim()
      : 'flux2-klein-4b';

  return {
    spec: IMAGE_MODEL_SPECS[baseKey],
    cliModel: trimmedModel,
    cliBaseModel: baseKey,
    displayModel: trimmedModel,
  };
}

async function unloadOllamaModels({ ollamaHost, activeOllamaModel }) {
  if (!ollamaHost) return;
  const targets = new Set();
  if (typeof activeOllamaModel === 'string' && activeOllamaModel.trim()) {
    targets.add(activeOllamaModel.trim());
  }

  const fetchPsModels = async () => {
    try {
      const psResp = await fetch(`${ollamaHost}/api/ps`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!psResp.ok) return [];
      const psJson = await psResp.json();
      if (!Array.isArray(psJson?.models)) return [];
      return psJson.models
        .map((m) => (typeof m?.name === 'string' && m.name.trim()) || (typeof m?.model === 'string' && m.model.trim()) || '')
        .filter(Boolean);
    } catch {
      return null;
    }
  };

  const initialLoaded = await fetchPsModels();
  if (Array.isArray(initialLoaded)) {
    for (const m of initialLoaded) {
      targets.add(m);
    }
  }

  if (targets.size === 0) return;

  for (const modelName of targets) {
    try {
      await fetch(`${ollamaHost}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelName, keep_alive: 0 }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Ignore if Ollama is stopped or model not loaded
    }
  }

  // Verify Ollama actually freed VRAM/unified memory via /api/ps polling + `ollama stop` fallback
  const ollamaCli = resolveMfluxBinary('ollama');
  const deadline = Date.now() + 6000;
  let issuedStopFallback = false;
  while (Date.now() < deadline) {
    const remaining = await fetchPsModels();
    if (remaining === null || remaining.length === 0) {
      return;
    }
    if (!issuedStopFallback && ollamaCli) {
      issuedStopFallback = true;
      for (const m of remaining) {
        try {
          await execFileAsync(ollamaCli, ['stop', m], { timeout: 4000 });
        } catch {
          // Ignore stop errors
        }
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function enhancePromptWithOllama({ ollamaHost, activeOllamaModel, prompt, isEdit }) {
  if (!ollamaHost || !activeOllamaModel || !prompt) return null;
  try {
    const systemInstruction = isEdit
      ? 'Rewrite the user image editing instruction into one crisp, specific, concrete visual editing prompt preserving requested identity, lighting, and composition. Output ONLY the rewritten prompt text with no quotes, markdown, or explanation.'
      : 'Expand the user image prompt into one crisp, detailed photography/illustration prompt describing subject, composition, lighting, materials, and mood. Output ONLY the expanded prompt text with no quotes, markdown, or explanation.';

    const resp = await fetch(`${ollamaHost}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: activeOllamaModel,
        stream: false,
        think: false,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: prompt },
        ],
        options: { temperature: 0.4, num_predict: 180 },
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const text = typeof data?.message?.content === 'string' ? data.message.content.trim() : '';
    if (!text) return null;
    return text.replace(/^["'`]+|["'`]+$/g, '').trim();
  } catch {
    return null;
  }
}

function sendSseEvent(res, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function resolveEditReferencePaths({ dataDir, chatImagesRootDir, dbHandle, referenceImageIds = [], referenceImages = [] }) {
  const { refsDir } = ensureImageDirs(dataDir);
  const paths = [];
  const tempRefFiles = [];

  for (const refId of referenceImageIds) {
    if (typeof refId !== 'string' || !refId.trim()) continue;
    const rec = dbHandle.getGeneratedImageRecord(refId.trim());
    if (!rec) {
      throw new ImageGenError(`Reference image "${refId}" not found.`, 404, 'REF_NOT_FOUND');
    }
    const safePath = resolveConfinedImagePath(dataDir, rec.file_path);
    if (!fs.existsSync(safePath)) {
      throw new ImageGenError('Reference image file is missing on disk.', 404, 'REF_FILE_MISSING');
    }
    paths.push(safePath);
  }

  for (const refObj of referenceImages) {
    if (!refObj || typeof refObj !== 'object') continue;
    if (typeof refObj.url === 'string' && refObj.url.startsWith('/api/images/file/')) {
      const id = decodeURIComponent(refObj.url.slice('/api/images/file/'.length));
      const rec = dbHandle.getGeneratedImageRecord(id);
      if (rec) {
        const safePath = resolveConfinedImagePath(dataDir, rec.file_path);
        if (fs.existsSync(safePath)) {
          paths.push(safePath);
          continue;
        }
      }
    }
    if (typeof refObj.url === 'string' && refObj.url.startsWith('/api/images/') && chatImagesRootDir) {
      const segments = refObj.url.slice('/api/images/'.length).split('/');
      if (segments.length === 2 && segments[0] !== 'file') {
        const chatImgPath = path.resolve(
          chatImagesRootDir,
          decodeURIComponent(segments[0]),
          decodeURIComponent(segments[1])
        );
        const chatRootReal = fs.existsSync(chatImagesRootDir)
          ? fs.realpathSync(chatImagesRootDir)
          : path.resolve(chatImagesRootDir);
        const resolvedReal = fs.existsSync(chatImgPath) ? fs.realpathSync(chatImgPath) : '';
        if (resolvedReal && resolvedReal.startsWith(`${chatRootReal}${path.sep}`)) {
          paths.push(resolvedReal);
          continue;
        }
      }
    }
    if (typeof refObj.contentBase64 === 'string' && refObj.contentBase64.trim()) {
      const { mimeType, rawBase64 } = stripBase64Prefix(
        refObj.contentBase64,
        refObj.mimeType || 'image/png'
      );
      const ext = ALLOWED_REF_MIME_TO_EXT[mimeType] || 'png';
      const buf = Buffer.from(rawBase64, 'base64');
      if (buf.length === 0 || buf.length > 25 * 1024 * 1024) {
        throw new ImageGenError('Reference image is empty or exceeds 25 MB.', 400, 'INVALID_REF_IMAGE');
      }
      const refPath = path.join(refsDir, `ref-${crypto.randomUUID()}.${ext}`);
      fs.writeFileSync(refPath, buf);
      paths.push(refPath);
      tempRefFiles.push(refPath);
    }
  }

  return { paths, tempRefFiles };
}

function buildMfluxArgs({
  spec,
  cliModel,
  cliBaseModel,
  quantize,
  promptFilePath,
  outputPath,
  width,
  height,
  steps,
  seed,
  lowRam,
  vaeTileSize,
  mlxCacheLimitGb,
  smallTextEncoder,
  smallDecoder,
  noExif,
  referencePaths = [],
}) {
  const args = ['--prompt-file', promptFilePath];

  if (cliBaseModel) {
    args.push('--model', cliModel, '--base-model', cliBaseModel);
  } else {
    args.push('--model', cliModel);
  }

  const isPreQuantized = /(?:mflux-)?q[48]$/i.test(cliModel);
  if (!isPreQuantized && (quantize === 4 || quantize === 8)) {
    args.push('-q', String(quantize));
  }

  if (referencePaths.length > 0 && spec.editBinary) {
    args.push('--image-paths', ...referencePaths);
  }

  args.push('--width', String(width), '--height', String(height));

  if (Number.isFinite(steps) && steps > 0) {
    args.push('--steps', String(Math.round(steps)));
  }

  if (spec.guidance !== null && spec.guidance !== undefined) {
    args.push('--guidance', String(spec.guidance));
  }

  if (Number.isInteger(seed) && seed >= 0) {
    args.push('--seed', String(seed));
  }

  if (lowRam && spec.supportsLowRam) {
    args.push('--low-ram');
  }

  if (Number.isFinite(mlxCacheLimitGb) && mlxCacheLimitGb > 0) {
    args.push('--mlx-cache-limit-gb', String(mlxCacheLimitGb));
  }

  if (Number.isFinite(vaeTileSize) && vaeTileSize >= 64 && spec.supportsVaeTile) {
    args.push('--vae-tile-size', String(Math.round(vaeTileSize)));
  }

  if (smallTextEncoder && spec.supportsSmallTextEncoder) {
    args.push('--small-text-encoder');
  }

  if (smallDecoder && spec.supportsSmallDecoder) {
    args.push('--small-decoder');
  }

  if (noExif) {
    args.push('--no-exif');
  }

  args.push('--output', outputPath);
  return args;
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
}

function isNoisyHfWarningLine(clean) {
  if (!clean) return true;
  if (/unauthenticated requests to the hf hub/i.test(clean)) return true;
  if (/\bHF_TOKEN\b|huggingface\.co\/settings\/tokens/i.test(clean)) return true;
  if (/^(?:warning|info|note)\s*:/i.test(clean)) return true;
  if (/FutureWarning|DeprecationWarning|UserWarning/i.test(clean)) return true;
  return false;
}

function classifyMfluxProgressLine(rawLine, state) {
  const clean = stripAnsi(rawLine).trim();
  if (!clean || isNoisyHfWarningLine(clean)) {
    return null;
  }

  const isByteUnitLine = /\b\d+(?:\.\d+)?\s*(?:B|kB|MB|GB|MiB|GiB)(?:\/s)?\b/i.test(clean);
  const isDownloadKeyword = /\b(?:downloading|fetching\s+\d+\s+files?|hf_hub|snapshot)\b/i.test(clean);

  // 1. Download progress (ignore step detection on file-count / byte download bars)
  if (!state.emittedGenerating && (isDownloadKeyword || isByteUnitLine)) {
    const pctMatch = /(\d{1,3})%/.exec(clean);
    const sizeMatch = /(\d+(?:\.\d+)?\s*(?:kB|MB|GB|MiB|GiB))(?![/a-zA-Z])/i.exec(clean);
    const pct = pctMatch ? Math.min(100, Number(pctMatch[1])) : undefined;
    const sizeText = sizeMatch ? sizeMatch[1] : null;
    const suffixParts = [];
    if (pct !== undefined && pct > 0) suffixParts.push(`${pct}%`);
    if (sizeText) suffixParts.push(sizeText);
    const suffix = suffixParts.length > 0 ? ` ${suffixParts.join(' · ')}` : '';
    return {
      stage: 'loading_model',
      isDownload: true,
      percent: pct,
      message: `Downloading model weights (first run only)...${suffix}`,
    };
  }

  // 2. Denoising step progress: e.g. tqdm `50%|████| 2/4 [00:12<00:12, 6.1s/it]` or `step 2/4`
  const stepMatch = /(?:^|\s)(\d+)\s*\/\s*(\d+)(?:\s|\[|$)/.exec(clean);
  if (stepMatch && !/files/i.test(clean) && !isByteUnitLine) {
    const current = Number(stepMatch[1]);
    const total = Number(stepMatch[2]);
    if (total >= 1 && total <= 100 && current >= 0 && current <= total) {
      const percent = Math.round((current / total) * 100);
      return {
        stage: 'generating',
        isGenerating: true,
        currentStep: current,
        totalSteps: total,
        percent,
        message: `Generating step ${current} / ${total}...`,
      };
    }
  }

  // 3. Explicit GPU loading keywords prior to generation
  if (
    !state.emittedGenerating &&
    /\b(?:loading|initializing|converting|quantiz|warming|compil|metal|mlx|text.?encoder|transformer|vae)\b/i.test(
      clean
    )
  ) {
    return {
      stage: 'loading_model',
      message: 'Loading model into GPU memory...',
    };
  }

  // 4. Generic generation / denoising cue
  if (/\b(?:denois|sampl|generat(?:ing|e))\b/i.test(clean)) {
    const pctMatch = /(\d{1,3})%/.exec(clean);
    const percent = pctMatch ? Math.min(100, Number(pctMatch[1])) : undefined;
    return {
      stage: 'generating',
      isGenerating: true,
      percent,
      message:
        percent !== undefined
          ? `Generating (${percent}%)...`
          : 'Generating image on GPU...',
    };
  }

  return null;
}

function resolveImageStudioDebugLogPath(fallbackTmpDir) {
  try {
    const logsDir = path.join(os.homedir(), '.kora', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    return path.join(logsDir, 'image-studio-last.log');
  } catch {
    return path.join(fallbackTmpDir, 'image-studio-last.log');
  }
}

function extractMfluxError(stderrFull, stdoutFull, code, signal, binaryName, debugLogPath) {
  const combined = `${stripAnsi(stderrFull)}\n${stripAnsi(stdoutFull)}`;
  const rawLines = combined
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const meaningful = rawLines.filter((line) => {
    if (isNoisyHfWarningLine(line)) return false;
    if (/^\d{1,3}%\|/.test(line)) return false;
    if (/^(?:Fetching\s+\d+\s+files|Downloading bytes)\s*:/i.test(line)) return false;
    return true;
  });

  if (meaningful.length > 0) {
    const errIdx = meaningful.findLastIndex((line) =>
      /(?:Error|Exception|Traceback|ConnectionReset|MemoryError|Killed|SIGKILL|SIGTERM)\b/i.test(
        line
      )
    );
    if (errIdx >= 0) {
      const slice = meaningful.slice(Math.max(0, errIdx - 1), errIdx + 2).join(' — ');
      if (slice.length > 0) return slice.slice(0, 420);
    }
    return meaningful.slice(-3).join(' — ').slice(0, 420);
  }

  return `${binaryName} failed (exit ${code ?? signal ?? 'unknown'}) with no model progress. Full stderr logged at ${debugLogPath}.`;
}

async function runGeminiImage({
  apiKey,
  prompt,
  aspectRatio,
  imageSize,
  referencePaths = [],
  signal,
}) {
  const parts = [];
  for (const refPath of referencePaths) {
    const ext = path.extname(refPath).toLowerCase();
    const mimeType =
      ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
        ? 'image/webp'
        : 'image/png';
    const data = fs.readFileSync(refPath).toString('base64');
    parts.push({
      inlineData: {
        mimeType,
        data,
      },
    });
  }
  parts.push({ text: prompt });

  const safeAspect = GEMINI_ASPECT_RATIOS.has(aspectRatio) ? aspectRatio : '1:1';
  const safeSize = GEMINI_IMAGE_SIZES.has(imageSize) ? imageSize : '1K';

  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: {
          aspectRatio: safeAspect,
          imageSize: safeSize,
        },
      },
    }),
    signal,
  });

  if (!response.ok) {
    let errDetail = `Gemini API error (${response.status})`;
    try {
      const errJson = await response.json();
      if (errJson?.error?.message) {
        errDetail = errJson.error.message;
      }
    } catch {
      // Ignore parse error
    }
    throw new ImageGenError(errDetail, response.status >= 400 && response.status < 600 ? response.status : 502, 'GEMINI_API_ERROR');
  }

  const data = await response.json();
  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
  for (const cand of candidates) {
    const candParts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
    for (const part of candParts) {
      const inline = part.inlineData || part.inline_data;
      if (inline && typeof inline.data === 'string' && inline.data.length > 0) {
        return {
          buffer: Buffer.from(inline.data, 'base64'),
          mimeType: inline.mimeType || inline.mime_type || 'image/png',
        };
      }
    }
  }

  throw new ImageGenError(
    'Gemini Nano Banana 3 returned no image data.',
    502,
    'GEMINI_EMPTY_RESPONSE'
  );
}

function formatExtensionForMime(mimeType) {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

export async function runImageGenerationStream({
  req,
  res,
  body,
  mode = 'generate',
  dataDir,
  chatImagesRootDir,
  dbHandle,
  ollamaHost,
}) {
  if (activeJob) {
    res.writeHead(409, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: 'An image generation job is already running. Cancel it or wait for completion.',
        activeJobId: activeJob.jobId,
      })
    );
    return;
  }

  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Prompt is required.' }));
    return;
  }

  const settings = dbHandle.getSettings();
  const provider =
    body?.provider === 'gemini-api' || (!body?.provider && settings.imageProvider === 'gemini-api')
      ? 'gemini-api'
      : 'local-mflux';

  const jobId = crypto.randomUUID();
  const imageId = crypto.randomUUID();
  const startedAt = Date.now();
  const abortController = new AbortController();

  activeJob = {
    jobId,
    imageId,
    stage: 'starting',
    startedAt,
    child: null,
    abortController,
    cancelled: false,
  };

  let tempPromptPath = null;
  let tempRefFiles = [];
  let outputPath = null;
  let sseStarted = false;
  let keepaliveTimer = null;

  const startSse = () => {
    if (sseStarted) return;
    sseStarted = true;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    keepaliveTimer = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) {
        res.write(': keepalive\n\n');
      }
    }, 15000);
    keepaliveTimer.unref();
  };

  req.on('close', () => {
    if (!res.writableEnded && activeJob && activeJob.jobId === jobId) {
      cancelActiveJob(jobId);
    }
  });

  try {
    const { imagesDir, tmpDir } = ensureImageDirs(dataDir);
    const parentImageId =
      typeof body?.parentImageId === 'string' && body.parentImageId.trim()
        ? body.parentImageId.trim()
        : null;

    const { paths: referencePaths, tempRefFiles: createdTemps } =
      mode === 'edit' || (Array.isArray(body?.referenceImageIds) && body.referenceImageIds.length > 0) || (Array.isArray(body?.referenceImages) && body.referenceImages.length > 0)
        ? resolveEditReferencePaths({
            dataDir,
            chatImagesRootDir,
            dbHandle,
            referenceImageIds: Array.isArray(body?.referenceImageIds)
              ? body.referenceImageIds
              : parentImageId
              ? [parentImageId]
              : [],
            referenceImages: Array.isArray(body?.referenceImages) ? body.referenceImages : [],
          })
        : { paths: [], tempRefFiles: [] };
    tempRefFiles = createdTemps;

    if (mode === 'edit' && referencePaths.length === 0) {
      throw new ImageGenError(
        'Edit mode requires at least one reference image.',
        400,
        'MISSING_REFERENCE_IMAGE'
      );
    }

    const qualityPreset = body?.qualityPreset || settings.imageQualityPreset || 'balanced';
    const aspectRatio = body?.aspectRatio || settings.imageAspectRatio || '1:1';
    const { width, height } = resolveDimensions({
      qualityPreset,
      aspectRatio,
      width: Number(body?.width),
      height: Number(body?.height),
    });

    const enhancePrompt =
      body?.enhancePrompt !== undefined
        ? Boolean(body.enhancePrompt)
        : Boolean(settings.imageEnhancePrompt);
    const activeOllamaModel =
      typeof body?.activeOllamaModel === 'string' ? body.activeOllamaModel.trim() : '';

    startSse();
    sendSseEvent(res, { stage: 'queued', jobId, imageId, startedAt });

    let effectivePrompt = prompt;
    let enhancedPrompt = null;
    if (enhancePrompt && activeOllamaModel && provider === 'local-mflux') {
      activeJob.stage = 'enhancing_prompt';
      sendSseEvent(res, {
        stage: 'enhancing_prompt',
        jobId,
        startedAt,
        message: 'Refining visual prompt locally…',
      });
      enhancedPrompt = await enhancePromptWithOllama({
        ollamaHost,
        activeOllamaModel,
        prompt,
        isEdit: referencePaths.length > 0,
      });
      if (enhancedPrompt) {
        effectivePrompt = enhancedPrompt;
      }
      if (activeJob.cancelled) {
        sendSseEvent(res, { stage: 'cancelled', jobId });
        return;
      }
    }

    let modelName;
    let baseModelName = null;
    let usedSteps = null;
    let usedSeed =
      body?.seed !== undefined && body?.seed !== null && body?.seed !== ''
        ? Number.parseInt(String(body.seed), 10)
        : Number.isInteger(settings.imageSeed)
        ? settings.imageSeed
        : null;
    if (usedSeed !== null && (!Number.isInteger(usedSeed) || usedSeed < 0)) {
      usedSeed = null;
    }

    if (provider === 'gemini-api') {
      const apiKey =
        (typeof settings.geminiApiKey === 'string' && settings.geminiApiKey.trim()) ||
        (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) ||
        '';
      if (!apiKey) {
        throw new ImageGenError(
          'Gemini Nano Banana 3 API key is not configured. Add it in Settings → Image Studio.',
          400,
          'GEMINI_KEY_MISSING'
        );
      }

      modelName = 'gemini-nano-banana-3';
      activeJob.stage = 'generating';
      sendSseEvent(res, {
        stage: 'generating',
        jobId,
        provider: 'gemini-api',
        model: modelName,
        message: 'Generating image with Gemini Nano Banana 3…',
      });

      const geminiResult = await runGeminiImage({
        apiKey,
        prompt: effectivePrompt,
        aspectRatio,
        imageSize: body?.geminiImageSize || settings.geminiImageSize || '1K',
        referencePaths,
        signal: abortController.signal,
      });

      const ext = formatExtensionForMime(geminiResult.mimeType);
      outputPath = path.join(imagesDir, `${imageId}.${ext}`);
      fs.writeFileSync(outputPath, geminiResult.buffer);
    } else {
      const requestedModel = body?.model || settings.imageModel || 'flux2-klein-4b';
      const requestedBase = body?.baseModel || settings.imageBaseModel || 'flux2-klein-4b';
      const { spec, cliModel, cliBaseModel, displayModel } = resolveModelSpecAndName(
        requestedModel,
        requestedBase
      );

      modelName = displayModel;
      baseModelName = cliBaseModel || spec.id;

      const isEdit = referencePaths.length > 0;
      const binaryName = isEdit ? spec.editBinary : spec.generateBinary;
      if (!binaryName) {
        throw new ImageGenError(
          `${spec.label} does not support image-to-image editing. Switch to FLUX.2 Klein 4B.`,
          400,
          'EDIT_NOT_SUPPORTED'
        );
      }

      const binaryPath = resolveMfluxBinary(binaryName);
      if (!binaryPath) {
        throw new ImageGenError(
          `Local mflux binary "${binaryName}" was not found. Install via "uv tool install mflux" on Apple Silicon.`,
          400,
          'MFLUX_MISSING'
        );
      }

      activeJob.stage = 'unloading_llm';
      sendSseEvent(res, {
        stage: 'unloading_llm',
        jobId,
        startedAt,
        message: 'Freeing unified memory from Ollama…',
      });
      await unloadOllamaModels({ ollamaHost, activeOllamaModel });

      if (activeJob.cancelled) {
        sendSseEvent(res, { stage: 'cancelled', jobId });
        return;
      }

      if (usedSeed === null) {
        usedSeed = crypto.randomInt(0, 2 ** 31 - 1);
      }

      const rawSteps = Number(body?.steps);
      usedSteps =
        Number.isFinite(rawSteps) && rawSteps > 0
          ? Math.round(rawSteps)
          : Number.isFinite(settings.imageSteps) &&
            settings.imageSteps > 0 &&
            (displayModel === 'flux2-klein-4b' || displayModel === 'flux2-klein-4b-q4')
          ? Math.round(settings.imageSteps)
          : spec.defaultSteps;

      const quantize =
        body?.quantize !== undefined
          ? Number(body.quantize)
          : Number(settings.imageQuantize ?? 4);
      const lowRam =
        body?.lowRam !== undefined ? Boolean(body.lowRam) : Boolean(settings.imageLowRam);
      const vaeTileSize =
        body?.vaeTileSize !== undefined
          ? Number(body.vaeTileSize)
          : settings.imageVaeTileSize
          ? Number(settings.imageVaeTileSize)
          : null;
      const mlxCacheLimitGb =
        body?.mlxCacheLimitGb !== undefined
          ? Number(body.mlxCacheLimitGb)
          : Number(settings.imageMlxCacheLimitGb ?? 8);
      const smallTextEncoder =
        body?.smallTextEncoder !== undefined
          ? Boolean(body.smallTextEncoder)
          : Boolean(settings.imageSmallTextEncoder);
      const smallDecoder =
        body?.smallDecoder !== undefined
          ? Boolean(body.smallDecoder)
          : Boolean(settings.imageSmallDecoder);
      const noExif =
        body?.noExif !== undefined ? Boolean(body.noExif) : Boolean(settings.imageNoExif);

      tempPromptPath = path.join(tmpDir, `${jobId}.prompt.txt`);
      fs.writeFileSync(tempPromptPath, effectivePrompt, 'utf8');
      outputPath = path.join(imagesDir, `${imageId}.png`);

      const args = buildMfluxArgs({
        spec,
        cliModel,
        cliBaseModel,
        quantize,
        promptFilePath: tempPromptPath,
        outputPath,
        width,
        height,
        steps: usedSteps,
        seed: usedSeed,
        lowRam,
        vaeTileSize,
        mlxCacheLimitGb,
        smallTextEncoder,
        smallDecoder,
        noExif,
        referencePaths,
      });

      const debugLogPath = resolveImageStudioDebugLogPath(tmpDir);
      const disableHfXet = Boolean(
        body?.disableHfXet !== undefined ? body.disableHfXet : settings.imageDisableHfXet
      );
      let logStream = null;
      try {
        logStream = fs.createWriteStream(debugLogPath, { flags: 'w' });
        logStream.write(
          `[${new Date().toISOString()}] jobId=${jobId} disableHfXet=${disableHfXet}\ncmd: ${binaryPath} ${args.join(' ')}\n\n`
        );
      } catch {
        logStream = null;
      }

      activeJob.stage = 'loading_model';
      sendSseEvent(res, {
        stage: 'loading_model',
        jobId,
        model: displayModel,
        steps: usedSteps,
        seed: usedSeed,
        width,
        height,
        startedAt,
        message: 'Loading model into GPU memory...',
      });

      await new Promise((resolve, reject) => {
        const spawnEnv = {
          ...process.env,
          PATH: getBinarySearchDirs().join(path.delimiter),
          PYTHONUNBUFFERED: '1',
        };
        if (disableHfXet) {
          spawnEnv.HF_HUB_DISABLE_XET = '1';
        }
        const child = spawn(binaryPath, args, {
          detached: true,
          env: spawnEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        activeJob.child = child;

        let stderrFull = '';
        let stdoutFull = '';
        const parseState = {
          emittedGenerating: false,
          lastSentAt: 0,
          lastMessage: '',
        };

        const handleLine = (line) => {
          const parsed = classifyMfluxProgressLine(line, parseState);
          if (!parsed) return;

          const now = Date.now();
          if (parsed.isGenerating) {
            parseState.emittedGenerating = true;
            activeJob.stage = 'generating';
            sendSseEvent(res, {
              stage: 'generating',
              jobId,
              model: displayModel,
              width,
              height,
              startedAt,
              ...(parsed.currentStep !== undefined
                ? { currentStep: parsed.currentStep, totalSteps: parsed.totalSteps }
                : {}),
              ...(parsed.percent !== undefined ? { percent: parsed.percent } : {}),
              message: parsed.message,
            });
            parseState.lastSentAt = now;
            parseState.lastMessage = parsed.message;
            return;
          }

          if (
            parsed.message !== parseState.lastMessage &&
            (!parsed.isDownload || now - parseState.lastSentAt >= 350)
          ) {
            sendSseEvent(res, {
              stage: 'loading_model',
              jobId,
              model: displayModel,
              width,
              height,
              startedAt,
              ...(parsed.percent !== undefined ? { percent: parsed.percent } : {}),
              message: parsed.message,
            });
            parseState.lastSentAt = now;
            parseState.lastMessage = parsed.message;
          }
        };

        child.stdout.on('data', (chunk) => {
          const text = chunk.toString('utf8');
          stdoutFull = (stdoutFull + text).slice(-64000);
          if (logStream && !logStream.destroyed) {
            logStream.write(text);
          }
          for (const line of text.split(/[\r\n]+/)) {
            handleLine(line);
          }
        });

        child.stderr.on('data', (chunk) => {
          const text = chunk.toString('utf8');
          stderrFull = (stderrFull + text).slice(-64000);
          if (logStream && !logStream.destroyed) {
            logStream.write(text);
          }
          for (const line of text.split(/[\r\n]+/)) {
            handleLine(line);
          }
        });

        child.on('error', (err) => {
          if (logStream && !logStream.destroyed) {
            logStream.end(`\n[spawn error] ${err.message}\n`);
          }
          reject(
            new ImageGenError(
              `Failed to launch ${binaryName}: ${err.message}`,
              500,
              'MFLUX_SPAWN_ERROR'
            )
          );
        });

        child.on('close', (code, signal) => {
          activeJob.child = null;
          if (logStream && !logStream.destroyed) {
            logStream.end(`\n[exit code=${code} signal=${signal}]\n`);
          }
          if (activeJob.cancelled) {
            reject(new ImageGenError('Image generation cancelled.', 499, 'CANCELLED'));
            return;
          }
          if (code === 0 && fs.existsSync(outputPath)) {
            resolve();
            return;
          }
          const detail = extractMfluxError(
            stderrFull,
            stdoutFull,
            code,
            signal,
            binaryName,
            debugLogPath
          );
          reject(new ImageGenError(detail, 500, 'MFLUX_EXEC_ERROR'));
        });
      });
    }

    const durationMs = Date.now() - startedAt;
    const saved = dbHandle.createGeneratedImage({
      id: imageId,
      conversationId: body?.chatId || null,
      messageId: body?.messageId || null,
      parentImageId,
      prompt,
      enhancedPrompt,
      model: modelName,
      baseModel: baseModelName,
      provider,
      width,
      height,
      steps: usedSteps,
      seed: usedSeed,
      filePath: outputPath,
      referencePaths,
      durationMs,
      createdAt: startedAt,
    });

    if (body?.chatId && body?.messageId) {
      dbHandle.updateSingleMessage(body.chatId, body.messageId, {
        content: enhancedPrompt
          ? `Generated image (${modelName}, ${width}×${height}).`
          : `Generated image (${modelName}, ${width}×${height}).`,
        generatedImage: saved,
      });
    }

    sendSseEvent(res, {
      stage: 'done',
      jobId,
      image: saved,
    });
  } catch (err) {
    if (outputPath && fs.existsSync(outputPath)) {
      try {
        fs.unlinkSync(outputPath);
      } catch {
        // Ignore cleanup failure
      }
    }

    if (activeJob?.cancelled || err?.code === 'CANCELLED' || err?.name === 'AbortError') {
      if (!sseStarted) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ cancelled: true, jobId }));
      } else {
        sendSseEvent(res, { stage: 'cancelled', jobId });
      }
      return;
    }

    const status = err instanceof ImageGenError ? err.statusCode : 500;
    const message = err instanceof Error ? err.message : 'Image generation failed.';
    if (!sseStarted) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: message, code: err?.code || 'IMAGE_GEN_ERROR' }));
    } else {
      sendSseEvent(res, {
        stage: 'error',
        jobId,
        error: message,
        code: err?.code || 'IMAGE_GEN_ERROR',
      });
    }
  } finally {
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
    if (tempPromptPath && fs.existsSync(tempPromptPath)) {
      try {
        fs.unlinkSync(tempPromptPath);
      } catch {
        // Ignore
      }
    }
    for (const refFile of tempRefFiles) {
      if (fs.existsSync(refFile)) {
        try {
          fs.unlinkSync(refFile);
        } catch {
          // Ignore
        }
      }
    }
    if (activeJob && activeJob.jobId === jobId) {
      activeJob = null;
    }
    if (sseStarted && !res.writableEnded) {
      res.end();
    }
  }
}

export function cancelActiveJob(targetJobId) {
  if (!activeJob) {
    return { cancelled: false, reason: 'No active job' };
  }
  if (targetJobId && activeJob.jobId !== targetJobId) {
    return { cancelled: false, reason: 'Job ID mismatch' };
  }

  activeJob.cancelled = true;
  try {
    activeJob.abortController.abort();
  } catch {
    // Ignore
  }

  const child = activeJob.child;
  if (child && child.pid) {
    const signalGroup = (sig) => {
      try {
        // Negative PID signals the entire detached POSIX process group (python + download helpers)
        process.kill(-child.pid, sig);
        return true;
      } catch {
        try {
          child.kill(sig);
          return true;
        } catch {
          return false;
        }
      }
    };

    signalGroup('SIGTERM');
    setTimeout(() => {
      try {
        if (child.exitCode === null) {
          signalGroup('SIGKILL');
        }
      } catch {
        // Ignore
      }
    }, 1500).unref();
  }

  return { cancelled: true, jobId: activeJob.jobId };
}

const RELEVANT_HF_CACHE_RE = /(?:mflux|flux|qwen3|aiartlab|z-image)/i;

export function getHfHubCacheDir() {
  if (process.env.HF_HUB_CACHE && process.env.HF_HUB_CACHE.trim()) {
    return path.resolve(process.env.HF_HUB_CACHE.trim());
  }
  const hfHome =
    process.env.HF_HOME && process.env.HF_HOME.trim()
      ? path.resolve(process.env.HF_HOME.trim())
      : path.join(os.homedir(), '.cache', 'huggingface');
  return path.join(hfHome, 'hub');
}

function repoKeyToId(repoKey) {
  return repoKey.replace(/^models--/, '').replace(/--/g, '/');
}

function scanDirectoryMetrics(rootDir, baseDir = rootDir) {
  let totalBytes = 0;
  let completeFileCount = 0;
  const incompleteFiles = [];

  if (!fs.existsSync(rootDir)) {
    return { totalBytes, completeFileCount, incompleteFiles };
  }

  let entries;
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return { totalBytes, completeFileCount, incompleteFiles };
  }

  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      const sub = scanDirectoryMetrics(fullPath, baseDir);
      totalBytes += sub.totalBytes;
      completeFileCount += sub.completeFileCount;
      incompleteFiles.push(...sub.incompleteFiles);
    } else if (entry.isFile()) {
      try {
        const stat = fs.statSync(fullPath);
        totalBytes += stat.size;
        if (entry.name.endsWith('.incomplete')) {
          incompleteFiles.push({
            relativePath: path.relative(baseDir, fullPath),
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          });
        } else {
          completeFileCount += 1;
        }
      } catch {
        // Ignore unreadable files
      }
    } else if (entry.isSymbolicLink()) {
      completeFileCount += 1;
    }
  }

  return { totalBytes, completeFileCount, incompleteFiles };
}

function assertConfinedInsideHub(hubRootReal, candidatePath) {
  const realTarget = fs.realpathSync(candidatePath);
  if (
    realTarget !== hubRootReal &&
    !realTarget.startsWith(`${hubRootReal}${path.sep}`)
  ) {
    throw new ImageGenError(
      'Cache path escapes Hugging Face hub directory.',
      403,
      'PATH_CONFINEMENT_VIOLATION'
    );
  }
  return realTarget;
}

export function inspectHfImageCache({ dbHandle }) {
  const hubDir = getHfHubCacheDir();
  const settings = dbHandle ? dbHandle.getSettings() : {};
  const debugLogPath = path.join(os.homedir(), '.kora', 'logs', 'image-studio-last.log');
  let logExists = false;
  let logSizeBytes = 0;
  try {
    if (fs.existsSync(debugLogPath)) {
      logExists = true;
      logSizeBytes = fs.statSync(debugLogPath).size;
    }
  } catch {
    // Ignore
  }

  const models = [];
  let totalCacheBytes = 0;

  if (fs.existsSync(hubDir)) {
    let entries = [];
    try {
      entries = fs.readdirSync(hubDir, { withFileTypes: true });
    } catch {
      entries = [];
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith('models--')) continue;
      const modelDir = path.join(hubDir, entry.name);
      const metrics = scanDirectoryMetrics(modelDir, modelDir);
      totalCacheBytes += metrics.totalBytes;

      if (RELEVANT_HF_CACHE_RE.test(entry.name)) {
        models.push({
          repoKey: entry.name,
          repoId: repoKeyToId(entry.name),
          totalBytes: metrics.totalBytes,
          completeFileCount: metrics.completeFileCount,
          incompleteFiles: metrics.incompleteFiles,
          hasIncomplete: metrics.incompleteFiles.length > 0,
        });
      }
    }
  }

  models.sort((a, b) => {
    if (a.hasIncomplete !== b.hasIncomplete) return a.hasIncomplete ? -1 : 1;
    return b.totalBytes - a.totalBytes;
  });

  return {
    cacheRoot: hubDir,
    totalCacheBytes,
    models,
    disableXet: Boolean(settings.imageDisableHfXet),
    logPath: debugLogPath,
    logExists,
    logSizeBytes,
    jobRunning: Boolean(activeJob),
  };
}

function collectIncompleteFiles(dirPath, hubRootReal, found = []) {
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return found;
  }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isSymbolicLink()) {
      // Skip symlinks to avoid following links outside the cache root
      continue;
    }
    if (entry.isDirectory()) {
      const realDir = assertConfinedInsideHub(hubRootReal, fullPath);
      collectIncompleteFiles(realDir, hubRootReal, found);
    } else if (entry.isFile() && entry.name.endsWith('.incomplete')) {
      const realFile = assertConfinedInsideHub(hubRootReal, fullPath);
      found.push(realFile);
    }
  }
  return found;
}

export function clearHfIncompleteShards() {
  if (activeJob) {
    throw new ImageGenError(
      'Cannot clear cache while an image generation job is running.',
      409,
      'JOB_RUNNING'
    );
  }

  const hubDir = getHfHubCacheDir();
  if (!fs.existsSync(hubDir)) {
    return { removedCount: 0, reclaimedBytes: 0, errors: [] };
  }

  const hubRootReal = fs.realpathSync(hubDir);
  const targets = collectIncompleteFiles(hubRootReal, hubRootReal, []);
  let removedCount = 0;
  let reclaimedBytes = 0;
  const errors = [];

  for (const filePath of targets) {
    try {
      const realFile = assertConfinedInsideHub(hubRootReal, filePath);
      const size = fs.statSync(realFile).size;
      fs.unlinkSync(realFile);
      removedCount += 1;
      reclaimedBytes += size;

      // Also remove matching stale .lock file if it exists right alongside
      const basePrefix = realFile.replace(/\.incomplete$/, '');
      const lockCandidate = `${basePrefix}.lock`;
      if (fs.existsSync(lockCandidate)) {
        try {
          const lstat = fs.lstatSync(lockCandidate);
          if (!lstat.isSymbolicLink() && lstat.isFile()) {
            const realLock = assertConfinedInsideHub(hubRootReal, lockCandidate);
            fs.unlinkSync(realLock);
          }
        } catch {
          // Ignore lock cleanup errors
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  return { removedCount, reclaimedBytes, errors };
}

export function deleteHfCacheRepo(repoKey) {
  if (activeJob) {
    throw new ImageGenError(
      'Cannot delete model cache while an image generation job is running.',
      409,
      'JOB_RUNNING'
    );
  }

  if (
    typeof repoKey !== 'string' ||
    !repoKey.startsWith('models--') ||
    repoKey.includes('..') ||
    repoKey.includes('/') ||
    repoKey.includes('\\')
  ) {
    throw new ImageGenError('Invalid model cache repository key.', 400, 'INVALID_REPO_KEY');
  }

  const hubDir = getHfHubCacheDir();
  if (!fs.existsSync(hubDir)) {
    throw new ImageGenError('Hugging Face cache directory not found.', 404, 'CACHE_NOT_FOUND');
  }

  const hubRootReal = fs.realpathSync(hubDir);
  const candidate = path.join(hubRootReal, repoKey);
  if (!fs.existsSync(candidate)) {
    throw new ImageGenError('Model cache directory not found.', 404, 'REPO_NOT_FOUND');
  }

  const lstat = fs.lstatSync(candidate);
  if (lstat.isSymbolicLink()) {
    throw new ImageGenError('Refusing to delete symbolic link cache entry.', 403, 'PATH_CONFINEMENT_VIOLATION');
  }

  const realTarget = assertConfinedInsideHub(hubRootReal, candidate);
  const metrics = scanDirectoryMetrics(realTarget, realTarget);
  fs.rmSync(realTarget, { recursive: true, force: true });
  return {
    deleted: true,
    repoKey,
    repoId: repoKeyToId(repoKey),
    reclaimedBytes: metrics.totalBytes,
  };
}
