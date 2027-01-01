export type Theme = 'dark' | 'light';

export type ThinkingMode = 'fast' | 'think';

export type ThinkingValue = boolean | string;

export interface ThinkingMetadata {
  values?: ThinkingValue[];
  default?: ThinkingValue;
}

export type MessageRole = 'user' | 'assistant';

export interface RagSource {
  id: string;
  fileId: string;
  filename: string;
  section: string;
  text: string;
  score: number;
  matchType?: 'hybrid' | 'keyword' | 'vector';
}

export type AttachmentStatus = 'indexing' | 'ready' | 'error';

export interface ChatAttachment {
  id: string;
  fileId?: string;
  filename: string;
  size: number;
  chunkCount?: number;
  status: AttachmentStatus;
  error?: string;
}

export interface ChatImage {
  id: string;
  filename: string;
  mimeType: string;
  url: string;
}

export interface PendingImage {
  id: string;
  filename: string;
  mimeType: string;
  previewUrl: string;
  rawBase64: string;
}

export type ToolTraceStatus =
  | 'pending_confirm'
  | 'running'
  | 'success'
  | 'error'
  | 'denied';

export interface ToolTraceItem {
  callId: string;
  toolName: string;
  displayName?: string;
  serverName?: string;
  confirmationId?: string;
  args: Record<string, unknown>;
  status: ToolTraceStatus;
  durationMs?: number;
  output?: string;
  error?: string;
}

export type ImageProvider = 'local-mflux' | 'gemini-api';
export type ImageQualityPreset = 'draft' | 'balanced' | 'sharp';
export type ImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
export type GeminiImageSize = '1K' | '2K';

export interface GeneratedImageRecord {
  id: string;
  conversationId?: string | null;
  messageId?: string | null;
  parentImageId?: string | null;
  prompt: string;
  enhancedPrompt?: string | null;
  model: string;
  baseModel?: string | null;
  provider: ImageProvider;
  width: number;
  height: number;
  steps?: number | null;
  seed?: number | null;
  url: string;
  durationMs?: number | null;
  createdAt: number;
}

export interface ImageStudioModelInfo {
  id: string;
  label: string;
  generateBinary: string;
  editBinary: string | null;
  defaultSteps: number;
  guidance: number | null;
  supportsEdit: boolean;
  supportsSmallTextEncoder: boolean;
  supportsSmallDecoder: boolean;
  supportsVaeTile: boolean;
  supportsLowRam: boolean;
  minRamGb: number;
  note: string;
  generateAvailable: boolean;
  editAvailable: boolean;
}

export interface ImageStudioStatus {
  mfluxInstalled: boolean;
  mfluxVersion: string | null;
  isAppleSilicon: boolean;
  totalRamGb: number;
  binaries: Record<string, boolean>;
  models: ImageStudioModelInfo[];
  geminiConfigured: boolean;
  activeJob: {
    jobId: string;
    stage: string;
    startedAt: number;
  } | null;
}

export interface ImageGenerationProgress {
  jobId: string;
  stage:
    | 'queued'
    | 'enhancing_prompt'
    | 'unloading_llm'
    | 'loading_model'
    | 'generating'
    | 'done'
    | 'error'
    | 'cancelled';
  message?: string;
  currentStep?: number;
  totalSteps?: number;
  percent?: number;
  width?: number;
  height?: number;
  seed?: number;
  model?: string;
  startedAt?: number;
  error?: string;
}

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  thinking?: string;
  thinkingDurationSec?: number;
  createdAt: number;
  isError?: boolean;
  sources?: RagSource[];
  images?: ChatImage[];
  toolCalls?: ToolTraceItem[];
  toolWarning?: string;
  generatedImage?: GeneratedImageRecord;
  imageProgress?: ImageGenerationProgress;
}

export interface Chat {
  id: string;
  title: string;
  titleCustomized?: boolean;
  messages: Message[];
  attachments?: ChatAttachment[];
  model: string;
  createdAt: number;
  updatedAt: number;
}

export interface OllamaModel {
  name: string;
  model: string;
  modified_at?: string;
  size?: number;
  capabilities?: string[];
  supportsVision?: boolean;
  supportsThinking?: boolean;
  supportsTools?: boolean;
  thinkingConfig?: ThinkingMetadata | null;
  details?: {
    family?: string;
    families?: string[] | null;
    parameter_size?: string;
    quantization_level?: string;
  };
}

export type TtsEngine = 'macos' | 'kokoro';

export interface WhisperModelFile {
  filename: string;
  path: string;
  displayPath: string;
  sizeBytes: number;
}

export interface MacOsVoiceInfo {
  name: string;
  locale: string;
  sample: string;
}

export interface KokoroVoiceInfo {
  id: string;
  name: string;
  language: string;
  gender: string;
}

export interface VoiceStatusResponse {
  whisper: {
    cliFound: boolean;
    cliPath: string | null;
    configuredModelPath: string;
    modelExists: boolean;
    models: WhisperModelFile[];
  };
  tts: {
    macVoices: MacOsVoiceInfo[];
    kokoro: {
      installed: boolean;
      initialized: boolean;
      initializing: boolean;
      error: string | null;
      voices: KokoroVoiceInfo[];
    };
  };
}

export interface KoraSettings {
  systemPrompt: string;
  temperature: number;
  autoGenerateTitles: boolean;
  autoMemoryEnabled: boolean;
  theme: Theme;
  thinkingMode: ThinkingMode;
  selectedModel: string;
  toolsCalculatorEnabled: boolean;
  toolsDatetimeEnabled: boolean;
  toolsNotesEnabled: boolean;
  notesFolderPath: string;
  toolsCalendarEnabled: boolean;
  toolsWebSearchEnabled: boolean;
  searxngUrl: string;
  voiceSttModelPath: string;
  voiceAutoSend: boolean;
  voiceTtsEngine: TtsEngine;
  voiceTtsVoice: string;
  voiceTtsSpeed: number;
  voiceAutoRead: boolean;
  imageProvider: ImageProvider;
  imageModel: string;
  imageBaseModel: string;
  imageQuantize: number;
  imageQualityPreset: ImageQualityPreset;
  imageAspectRatio: ImageAspectRatio;
  imageSteps: number;
  imageSeed: number | null;
  imageLowRam: boolean;
  imageVaeTileSize: number | null;
  imageMlxCacheLimitGb: number;
  imageSmallTextEncoder: boolean;
  imageSmallDecoder: boolean;
  imageNoExif: boolean;
  imageEnhancePrompt: boolean;
  imageDisableHfXet: boolean;
  geminiApiKey?: string;
  geminiKeyConfigured?: boolean;
  clearGeminiApiKey?: boolean;
  geminiImageSize: GeminiImageSize;
  setupWizardDismissed: boolean;
  autoCheckUpdates: boolean;
}

export interface SystemDependenciesResponse {
  hardware: {
    platform: string;
    arch: string;
    isAppleSilicon: boolean;
    totalRamGb: number;
    homeFreeBytes: number | null;
    dataFreeBytes: number | null;
    lowDiskSpace: boolean;
    dataDir: string;
  };
  ollama: {
    installed: boolean;
    binaryPath: string | null;
    version: string | null;
    host: string;
    reachable: boolean;
    installedModels: string[];
    recommendedModel: string;
    hasRecommendedModel: boolean;
  };
  whisper: {
    installed: boolean;
    binaryPath: string | null;
    modelFound: boolean;
    modelPath: string | null;
  };
  mflux: {
    installed: boolean;
    flux2Path: string | null;
    flux2EditPath: string | null;
    version: string | null;
    flux2WeightsCached: boolean;
    recommendSmallEncoders: boolean;
  };
  setupWizardDismissed: boolean;
  autoCheckUpdates: boolean;
}

export interface HfCacheIncompleteFile {
  relativePath: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface HfCacheModelEntry {
  repoKey: string;
  repoId: string;
  totalBytes: number;
  completeFileCount: number;
  incompleteFiles: HfCacheIncompleteFile[];
  hasIncomplete: boolean;
}

export interface HfImageCacheResponse {
  cacheRoot: string;
  totalCacheBytes: number;
  models: HfCacheModelEntry[];
  disableXet: boolean;
  logPath: string;
  logExists: boolean;
  logSizeBytes: number;
  jobRunning: boolean;
}

export interface UpdateCheckResponse {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl?: string;
  notesSummary?: string[];
  dmgUrl?: string | null;
  zipUrl?: string | null;
  checksumsUrl?: string | null;
  publishedAt?: string | null;
  checkedAt?: string;
  offline?: boolean;
  cached?: boolean;
  error?: string;
}

export type McpTransportType = 'stdio' | 'http';

export interface McpServerToolInfo {
  name: string;
  namespacedName: string;
  description: string;
}

export interface McpServerView {
  id: string;
  name: string;
  transport: McpTransportType;
  command: string;
  args: string[];
  env: Record<string, string>;
  url: string;
  enabled: boolean;
  askBeforeRunning: boolean;
  askTools: string[];
  createdAt: number;
  status: 'connected' | 'connecting' | 'error' | 'disconnected';
  error: string | null;
  tools: McpServerToolInfo[];
  toolCount: number;
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

export interface TrainingExample {
  messageId: string;
  createdAt: number;
  model: string;
  messages: {
    role: 'system' | 'user' | 'assistant';
    content: string;
  }[];
}

export type MemoryCategory = 'project' | 'stack' | 'preference' | 'general';

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  sourceChatId?: string | null;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SearchResult {
  chatId: string;
  title: string;
  updatedAt: number;
  snippet: string;
}
