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
