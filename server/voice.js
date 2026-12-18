import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

export const MAX_WAV_BYTES = 15 * 1024 * 1024; // ~15 MB (~8 mins @ 16kHz mono 16-bit PCM)
export const KORA_MODELS_DIR = path.join(os.homedir(), '.kora', 'models');
export const DEFAULT_WHISPER_MODEL_PATH = path.join(KORA_MODELS_DIR, 'ggml-base.en.bin');
const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

export const DEFAULT_KOKORO_VOICES = [
  { id: 'af_heart', name: 'Heart (US Female)', language: 'en-us', gender: 'Female' },
  { id: 'af_bella', name: 'Bella (US Female)', language: 'en-us', gender: 'Female' },
  { id: 'af_sarah', name: 'Sarah (US Female)', language: 'en-us', gender: 'Female' },
  { id: 'am_michael', name: 'Michael (US Male)', language: 'en-us', gender: 'Male' },
  { id: 'am_adam', name: 'Adam (US Male)', language: 'en-us', gender: 'Male' },
  { id: 'bf_emma', name: 'Emma (UK Female)', language: 'en-gb', gender: 'Female' },
  { id: 'bm_george', name: 'George (UK Male)', language: 'en-gb', gender: 'Male' },
];

export class VoiceError extends Error {
  constructor(message, statusCode = 400, code = 'VOICE_ERROR', details = null) {
    super(message);
    this.name = 'VoiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function expandTilde(rawPath) {
  const str = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!str) return DEFAULT_WHISPER_MODEL_PATH;
  if (str === '~') return os.homedir();
  if (str.startsWith('~/')) return path.join(os.homedir(), str.slice(2));
  return str;
}

export function resolveWhisperCliPath() {
  const candidates = [
    '/opt/homebrew/bin/whisper-cli',
    '/usr/local/bin/whisper-cli',
  ];
  const envPath = process.env.PATH || '';
  for (const dir of envPath.split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, 'whisper-cli'));
  }

  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function listWhisperModels() {
  if (!fs.existsSync(KORA_MODELS_DIR)) {
    return [];
  }
  try {
    return fs
      .readdirSync(KORA_MODELS_DIR, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith('.bin'))
      .map((d) => ({
        filename: d.name,
        path: path.join(KORA_MODELS_DIR, d.name),
        displayPath: `~/.kora/models/${d.name}`,
        sizeBytes: fs.statSync(path.join(KORA_MODELS_DIR, d.name)).size,
      }))
      .sort((a, b) => a.filename.localeCompare(b.filename));
  } catch {
    return [];
  }
}

export async function listMacOsVoices() {
  if (process.platform !== 'darwin') return [];
  try {
    const { stdout } = await execFileAsync('say', ['-v', '?'], { timeout: 5000 });
    const voices = [];
    const seen = new Set();
    for (const rawLine of stdout.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const match = /^(.+?)\s+([a-z]{2,3}_[A-Z]{2,4})\s+#\s*(.*)$/.exec(line);
      if (!match) continue;
      const name = match[1].trim();
      const locale = match[2].trim();
      const sample = match[3].trim();
      const key = `${name}::${locale}`;
      if (seen.has(key)) continue;
      seen.add(key);
      voices.push({ name, locale, sample });
    }
    return voices;
  } catch {
    return [];
  }
}

export function sanitizeTextForSpeech(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';

  let text = rawText;

  // Replace fenced code blocks so TTS does not read punctuation line by line
  text = text.replace(/```[\s\S]*?```/g, ' Code block omitted. ');
  // Remove unclosed trailing code fences if any
  text = text.replace(/```[\s\S]*$/g, ' Code block omitted. ');
  // Replace inline code backticks while keeping the inner token
  text = text.replace(/`([^`\n]+)`/g, '$1');
  // Markdown links [label](url) -> label
  text = text.replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1');
  // Bare URLs
  text = text.replace(/https?:\/\/\S+/gi, 'link');
  // Raw HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  // Headings & blockquotes & list bullets
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s{0,3}>\s?/gm, '');
  text = text.replace(/^\s*[-*+]\s+/gm, '');
  text = text.replace(/^\s*\d+\.\s+/gm, '');
  // Bold / italic / strikethrough markers
  text = text.replace(/(\*\*|__|~~|\*|_)/g, '');
  // Collapse excessive whitespace/newlines into clean pauses
  text = text.replace(/\n{2,}/g, '. ').replace(/\n/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();

  return text;
}

function cleanWhisperTranscript(rawStdout) {
  const cleaned = String(rawStdout || '')
    .replace(/\[BLANK_AUDIO\]/gi, ' ')
    .replace(/\[SILENCE\]/gi, ' ')
    .replace(/\((?:music|applause|laughter|silence|noise|static)[^)]*\)/gi, ' ')
    .replace(/\[(?:music|applause|laughter|noise|static)[^\]]*\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

export async function transcribeAudioBuffer({ wavBuffer, modelPath }) {
  if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length === 0) {
    throw new VoiceError('No audio payload provided.', 400, 'EMPTY_AUDIO');
  }
  if (wavBuffer.length > MAX_WAV_BYTES) {
    throw new VoiceError(
      'Audio exceeds the 15 MB (~8 minute) local transcription limit.',
      413,
      'AUDIO_TOO_LARGE'
    );
  }
  if (
    wavBuffer.length < 44 ||
    wavBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    wavBuffer.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new VoiceError(
      'Expected a valid 16 kHz mono 16-bit PCM WAV file.',
      400,
      'INVALID_WAV'
    );
  }

  const whisperCli = resolveWhisperCliPath();
  if (!whisperCli) {
    throw new VoiceError(
      'whisper-cli was not found. Install it offline via Homebrew: "brew install whisper-cpp"',
      503,
      'WHISPER_CLI_MISSING',
      { installCommand: 'brew install whisper-cpp' }
    );
  }

  const resolvedModelPath = expandTilde(modelPath);
  if (!fs.existsSync(resolvedModelPath)) {
    throw new VoiceError(
      `Whisper model file not found at "${resolvedModelPath}". Download ggml-base.en.bin into ~/.kora/models/ and try again.`,
      503,
      'WHISPER_MODEL_MISSING',
      {
        expectedPath: resolvedModelPath,
        downloadCommand:
          'mkdir -p ~/.kora/models && curl -L -o ~/.kora/models/ggml-base.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin',
      }
    );
  }

  const tempWavPath = path.join(os.tmpdir(), `kora-stt-${crypto.randomUUID()}.wav`);
  const startedAt = Date.now();

  try {
    fs.writeFileSync(tempWavPath, wavBuffer);

    const args = ['-m', resolvedModelPath, '-f', tempWavPath, '-nt', '-np'];
    if (!path.basename(resolvedModelPath).toLowerCase().endsWith('.en.bin')) {
      args.push('-l', 'auto');
    }

    const { stdout } = await execFileAsync(whisperCli, args, {
      timeout: 60000,
      maxBuffer: 4 * 1024 * 1024,
    });

    const text = cleanWhisperTranscript(stdout);
    const durationMs = Date.now() - startedAt;
    return { text, durationMs };
  } catch (err) {
    if (err instanceof VoiceError) throw err;
    const rawMsg = [
      err?.stderr ? String(err.stderr) : '',
      err?.message ? String(err.message) : String(err),
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    throw new VoiceError(
      `whisper.cpp transcription failed: ${rawMsg}`,
      500,
      'TRANSCRIPTION_FAILED'
    );
  } finally {
    try {
      if (fs.existsSync(tempWavPath)) fs.unlinkSync(tempWavPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}

// --- Dual TTS: macOS say + Lazy Kokoro-82M ---

let kokoroInstance = null;
let kokoroInitPromise = null;
let kokoroLastError = null;

function isKokoroInstalled() {
  try {
    require.resolve('kokoro-js');
    return true;
  } catch {
    return false;
  }
}

function extractKokoroVoices(tts) {
  if (!tts || !tts.voices || typeof tts.voices !== 'object') {
    return DEFAULT_KOKORO_VOICES;
  }
  const entries = Object.entries(tts.voices).map(([id, meta]) => ({
    id,
    name: `${meta?.name || id}${meta?.language ? ` (${meta.language})` : ''}`,
    language: meta?.language || 'en-us',
    gender: meta?.gender || '',
  }));
  return entries.length > 0 ? entries : DEFAULT_KOKORO_VOICES;
}

export async function initKokoroEngine() {
  if (kokoroInstance) {
    return {
      initialized: true,
      voices: extractKokoroVoices(kokoroInstance),
    };
  }
  if (!isKokoroInstalled()) {
    throw new VoiceError(
      'kokoro-js package is not installed.',
      503,
      'KOKORO_NOT_INSTALLED'
    );
  }
  if (kokoroInitPromise) {
    return kokoroInitPromise;
  }

  kokoroLastError = null;
  kokoroInitPromise = (async () => {
    try {
      const { KokoroTTS } = await import('kokoro-js');
      const instance = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: 'q8',
        device: 'cpu',
      });
      kokoroInstance = instance;
      if (typeof instance.list_voices === 'function') {
        // Trigger list_voices check without crashing if console-only
        try {
          instance.voices;
        } catch {
          // ignore
        }
      }
      return {
        initialized: true,
        voices: extractKokoroVoices(instance),
      };
    } catch (err) {
      kokoroLastError = err instanceof Error ? err.message : String(err);
      throw err;
    } finally {
      kokoroInitPromise = null;
    }
  })();

  return kokoroInitPromise;
}

export function getKokoroStatus() {
  return {
    installed: isKokoroInstalled(),
    initialized: Boolean(kokoroInstance),
    initializing: Boolean(kokoroInitPromise),
    error: kokoroLastError,
    voices: kokoroInstance ? extractKokoroVoices(kokoroInstance) : DEFAULT_KOKORO_VOICES,
  };
}

function splitTextForKokoro(text, targetMin = 280, targetMax = 450) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length === 0) return [text];

  const chunks = [];
  let current = '';

  for (const sentence of sentences) {
    if (!current) {
      current = sentence;
    } else if (current.length + 1 + sentence.length <= targetMax) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      current = sentence;
    }

    if (current.length >= targetMin && current.length <= targetMax) {
      chunks.push(current);
      current = '';
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function concatFloat32Arrays(arrays) {
  const totalLen = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Float32Array(totalLen);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

async function synthesizeWithKokoro({ text, voice, speed }) {
  await initKokoroEngine();
  const { RawAudio } = await import('@huggingface/transformers');

  const availableVoices = extractKokoroVoices(kokoroInstance);
  const chosenVoice = availableVoices.some((v) => v.id === voice)
    ? voice
    : 'af_heart';
  const clampedSpeed = Math.min(1.5, Math.max(0.75, Number(speed) || 1.0));

  const chunks = splitTextForKokoro(text);
  const sampleBuffers = [];
  let sampleRate = 24000;

  for (const chunk of chunks) {
    const rawAudio = await kokoroInstance.generate(chunk, {
      voice: chosenVoice,
      speed: clampedSpeed,
    });
    if (rawAudio?.audio) {
      sampleBuffers.push(rawAudio.audio);
      if (rawAudio.sampling_rate) {
        sampleRate = rawAudio.sampling_rate;
      }
    }
  }

  if (sampleBuffers.length === 0) {
    throw new VoiceError('Kokoro generated empty audio.', 500, 'KOKORO_EMPTY');
  }

  const mergedSamples = concatFloat32Arrays(sampleBuffers);
  const combined = new RawAudio(mergedSamples, sampleRate);
  return Buffer.from(combined.toWav());
}

async function synthesizeWithMacOsSay({ text, voice, speed }) {
  if (process.platform !== 'darwin') {
    throw new VoiceError('macOS "say" TTS engine is only available on macOS.', 400, 'TTS_UNSUPPORTED');
  }

  const clampedSpeed = Math.min(1.5, Math.max(0.75, Number(speed) || 1.0));
  const wpm = Math.round(180 * clampedSpeed);

  let validatedVoice = '';
  const requestedVoice = typeof voice === 'string' ? voice.trim() : '';
  if (requestedVoice) {
    const installedVoices = await listMacOsVoices();
    const match = installedVoices.find((v) => v.name === requestedVoice);
    if (match) {
      validatedVoice = match.name;
    }
  }

  const token = crypto.randomUUID();
  const tempTxtPath = path.join(os.tmpdir(), `kora-say-${token}.txt`);
  const tempWavPath = path.join(os.tmpdir(), `kora-say-${token}.wav`);

  try {
    fs.writeFileSync(tempTxtPath, text, 'utf8');
    const args = [];
    if (validatedVoice) {
      args.push('-v', validatedVoice);
    }
    args.push('-r', String(wpm), '-o', tempWavPath, '--data-format=LEI16@22050', '-f', tempTxtPath);

    await execFileAsync('say', args, { timeout: 60000 });
    return fs.readFileSync(tempWavPath);
  } catch (err) {
    throw new VoiceError(
      `macOS say synthesis failed: ${err instanceof Error ? err.message : String(err)}`,
      500,
      'SAY_FAILED'
    );
  } finally {
    for (const p of [tempTxtPath, tempWavPath]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

export async function synthesizeSpeech({ text, engine = 'macos', voice = '', speed = 1.0 }) {
  const sanitized = sanitizeTextForSpeech(text);
  if (!sanitized) {
    throw new VoiceError('No speakable text found in this message.', 400, 'EMPTY_SPEECH');
  }

  if (engine === 'kokoro') {
    try {
      const wavBuffer = await synthesizeWithKokoro({
        text: sanitized,
        voice,
        speed,
      });
      return { wavBuffer, engineUsed: 'kokoro', fallbackFrom: null };
    } catch (err) {
      console.warn(
        '[kora-voice] Kokoro TTS failed; falling back to macOS say:',
        err instanceof Error ? err.message : String(err)
      );
      const wavBuffer = await synthesizeWithMacOsSay({
        text: sanitized,
        voice: '',
        speed,
      });
      return { wavBuffer, engineUsed: 'macos', fallbackFrom: 'kokoro' };
    }
  }

  const wavBuffer = await synthesizeWithMacOsSay({
    text: sanitized,
    voice,
    speed,
  });
  return { wavBuffer, engineUsed: 'macos', fallbackFrom: null };
}

export async function getVoiceStatus({ configuredModelPath } = {}) {
  const whisperCliPath = resolveWhisperCliPath();
  const resolvedModelPath = expandTilde(configuredModelPath);
  const models = listWhisperModels();
  const macVoices = await listMacOsVoices();
  const kokoro = getKokoroStatus();

  return {
    whisper: {
      cliFound: Boolean(whisperCliPath),
      cliPath: whisperCliPath,
      configuredModelPath: resolvedModelPath,
      modelExists: fs.existsSync(resolvedModelPath),
      models,
    },
    tts: {
      macVoices,
      kokoro,
    },
  };
}
