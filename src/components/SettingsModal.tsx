import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  FolderArchive,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Mic,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  GeminiImageSize,
  HfImageCacheResponse,
  ImageAspectRatio,
  ImageProvider,
  ImageQualityPreset,
  ImageStudioStatus,
  KoraSettings,
  McpServerView,
  McpTransportType,
  MemoryCategory,
  MemoryItem,
  TrainingExample,
  TtsEngine,
  UpdateCheckResponse,
  VoiceStatusResponse,
} from '../types';
import type { McpServerInput } from '../hooks/useMcpServers';

export type SettingsTab = 'general' | 'images' | 'memory' | 'tools' | 'voice' | 'data';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: KoraSettings;
  savedExamples: TrainingExample[];
  memories: MemoryItem[];
  mcpServers: McpServerView[];
  imageStatus?: ImageStudioStatus | null;
  onRefreshImageStatus?: () => void;
  onUpdateSettings: (patch: Partial<KoraSettings>) => void;
  onResetSystemPrompt: () => void;
  onRemoveTrainingExample: (messageId: string) => void;
  onAddMemory: (input: { content: string; category: MemoryCategory }) => Promise<void>;
  onUpdateMemory: (
    id: string,
    patch: Partial<Pick<MemoryItem, 'content' | 'category' | 'enabled'>>
  ) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onCreateMcpServer: (input: McpServerInput) => Promise<McpServerView>;
  onUpdateMcpServer: (id: string, patch: Partial<McpServerInput>) => Promise<McpServerView>;
  onDeleteMcpServer: (id: string) => Promise<void>;
  onReconnectMcpServer: (id: string) => Promise<McpServerView>;
  onImportJsonBackup: (payload: unknown) => Promise<{
    importedChats: number;
    importedMemories: number;
  }>;
  onOpenSetupWizard?: () => void;
  onCheckForUpdates?: () => Promise<UpdateCheckResponse | null>;
  onClose: () => void;
}

const TARGET_EXAMPLES = 200;

const CATEGORY_OPTIONS: { value: MemoryCategory; label: string }[] = [
  { value: 'project', label: 'Project' },
  { value: 'stack', label: 'Stack' },
  { value: 'preference', label: 'Preference' },
  { value: 'general', label: 'General' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getPromptSnippet(example: TrainingExample): string {
  const firstUser = example.messages.find((m) => m.role === 'user');
  const lastUser = [...example.messages].reverse().find((m) => m.role === 'user');
  const text = (lastUser?.content || firstUser?.content || 'Untitled example')
    .trim()
    .replace(/\s+/g, ' ');
  return text.length > 64 ? `${text.slice(0, 64).trimEnd()}…` : text;
}

function parseArgsString(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      // Fallback to whitespace split
    }
  }
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        args.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) args.push(current);
  return args;
}

function parseEnvLines(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function formatEnvLines(env: Record<string, string>): string {
  return Object.entries(env || {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

export function SettingsModal({
  open,
  initialTab = 'general',
  settings,
  savedExamples,
  memories,
  mcpServers,
  imageStatus: externalImageStatus,
  onRefreshImageStatus,
  onUpdateSettings,
  onResetSystemPrompt,
  onRemoveTrainingExample,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onCreateMcpServer,
  onUpdateMcpServer,
  onDeleteMcpServer,
  onReconnectMcpServer,
  onImportJsonBackup,
  onOpenSetupWizard,
  onCheckForUpdates,
  onClose,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [manageOpen, setManageOpen] = useState(false);

  // Memory add/edit states
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState<MemoryCategory>('general');
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState('');

  // DB size & import status
  const [dbSizeBytes, setDbSizeBytes] = useState<number | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [includeSecretsInBackup, setIncludeSecretsInBackup] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [restoringZip, setRestoringZip] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const restoreZipInputRef = useRef<HTMLInputElement | null>(null);

  // Update check state
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateCheckMsg, setUpdateCheckMsg] = useState<string | null>(null);

  // HF Image cache state
  const [imageCache, setImageCache] = useState<HfImageCacheResponse | null>(null);
  const [loadingImageCache, setLoadingImageCache] = useState(false);
  const [clearingIncomplete, setClearingIncomplete] = useState(false);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [copiedLogPath, setCopiedLogPath] = useState(false);

  // Tools & MCP states
  const [notesStats, setNotesStats] = useState<{
    valid: boolean;
    count: number;
    error?: string;
  } | null>(null);
  const [browsingNotes, setBrowsingNotes] = useState(false);
  const [macPermStatus, setMacPermStatus] = useState<{
    ok: boolean;
    calendar?: { ok: boolean; message: string };
    reminders?: { ok: boolean; message: string };
  } | null>(null);
  const [testingMacPerm, setTestingMacPerm] = useState(false);
  const [webTestStatus, setWebTestStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testingWeb, setTestingWeb] = useState(false);

  const [mcpFormOpen, setMcpFormOpen] = useState(false);
  const [editingMcpId, setEditingMcpId] = useState<string | null>(null);
  const [mcpName, setMcpName] = useState('');
  const [mcpTransport, setMcpTransport] = useState<McpTransportType>('stdio');
  const [mcpCommand, setMcpCommand] = useState('');
  const [mcpArgsText, setMcpArgsText] = useState('');
  const [mcpEnvText, setMcpEnvText] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpAskBeforeRunning, setMcpAskBeforeRunning] = useState(false);
  const [mcpEnabled, setMcpEnabled] = useState(true);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [mcpSaving, setMcpSaving] = useState(false);
  const [expandedMcpTools, setExpandedMcpTools] = useState<Set<string>>(new Set());

  // Voice settings state
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusResponse | null>(null);
  const [loadingVoiceStatus, setLoadingVoiceStatus] = useState(false);
  const [initializingKokoro, setInitializingKokoro] = useState(false);
  const [kokoroMsg, setKokoroMsg] = useState<string | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const testAudioRef = useRef<HTMLAudioElement | null>(null);
  const testUrlRef = useRef<string | null>(null);

  // Image Studio state
  const [localImageStatus, setLocalImageStatus] = useState<ImageStudioStatus | null>(null);
  const [loadingImageStatus, setLoadingImageStatus] = useState(false);
  const [geminiKeyDraft, setGeminiKeyDraft] = useState('');
  const [geminiKeyMsg, setGeminiKeyMsg] = useState<string | null>(null);
  const imageStatus = localImageStatus || externalImageStatus || null;

  const fetchImageCache = () => {
    setLoadingImageCache(true);
    void fetch('/api/images/cache')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: HfImageCacheResponse | null) => {
        if (d) setImageCache(d);
      })
      .catch(() => {})
      .finally(() => setLoadingImageCache(false));
  };

  const fetchImageStatus = () => {
    setLoadingImageStatus(true);
    void fetch('/api/images/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ImageStudioStatus | null) => {
        if (d) setLocalImageStatus(d);
      })
      .catch(() => {})
      .finally(() => setLoadingImageStatus(false));
    fetchImageCache();
    onRefreshImageStatus?.();
  };

  const fetchVoiceStatus = () => {
    setLoadingVoiceStatus(true);
    void fetch('/api/voice/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: VoiceStatusResponse | null) => {
        if (d) setVoiceStatus(d);
      })
      .catch(() => {})
      .finally(() => setLoadingVoiceStatus(false));
  };

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    } else {
      if (testAudioRef.current) {
        testAudioRef.current.pause();
        testAudioRef.current = null;
      }
      if (testUrlRef.current) {
        URL.revokeObjectURL(testUrlRef.current);
        testUrlRef.current = null;
      }
      setTestingVoice(false);
      setKokoroMsg(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (open && activeTab === 'voice') {
      fetchVoiceStatus();
    }
    if (open && activeTab === 'images') {
      fetchImageStatus();
    }
  }, [open, activeTab, settings.voiceSttModelPath]);

  useEffect(() => {
    if (!open || activeTab !== 'tools') return;
    const folder = settings.notesFolderPath.trim();
    if (!folder) {
      setNotesStats(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void fetch(`/api/tools/notes/stats?path=${encodeURIComponent(folder)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { valid: boolean; count: number; error?: string } | null) => {
          if (d) setNotesStats(d);
        })
        .catch(() => {});
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, activeTab, settings.notesFolderPath]);

  useEffect(() => {
    if (!open) {
      setManageOpen(false);
      setEditingMemId(null);
      setImportStatus(null);
      setMcpError(null);
      return;
    }

    void fetch('/api/backup/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { dbSizeBytes?: number } | null) => {
        if (d && typeof d.dbSizeBytes === 'number') {
          setDbSizeBytes(d.dbSizeBytes);
        }
      })
      .catch(() => {});

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const count = savedExamples.length;
  const progressPct = Math.min(100, (count / TARGET_EXAMPLES) * 100);
  const orderedExamples = [...savedExamples].reverse();

  const handleAddMemorySubmit = async () => {
    const trimmed = newMemoryText.trim();
    if (!trimmed) return;
    setNewMemoryText('');
    await onAddMemory({ content: trimmed, category: newMemoryCategory });
  };

  const handleCommitMemoryEdit = async (id: string) => {
    const trimmed = editingMemText.trim();
    setEditingMemId(null);
    if (!trimmed) return;
    await onUpdateMemory(id, { content: trimmed });
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-modal-header">
          <h2 id="settings-modal-title" className="settings-modal-title">
            Settings
          </h2>
          <button
            type="button"
            className="icon-btn settings-close-btn"
            onClick={onClose}
            aria-label="Close settings"
            title="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="Settings sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            className={`settings-tab-btn ${activeTab === 'general' ? 'active' : ''}`}
            onClick={() => setActiveTab('general')}
          >
            General
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'images'}
            className={`settings-tab-btn ${activeTab === 'images' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('images');
              fetchImageStatus();
            }}
          >
            Image Studio
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'memory'}
            className={`settings-tab-btn ${activeTab === 'memory' ? 'active' : ''}`}
            onClick={() => setActiveTab('memory')}
          >
            Memory ({memories.filter((m) => m.enabled).length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tools'}
            className={`settings-tab-btn ${activeTab === 'tools' ? 'active' : ''}`}
            onClick={() => setActiveTab('tools')}
          >
            Tools &amp; MCP
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'voice'}
            className={`settings-tab-btn ${activeTab === 'voice' ? 'active' : ''}`}
            onClick={() => setActiveTab('voice')}
          >
            Voice
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'data'}
            className={`settings-tab-btn ${activeTab === 'data' ? 'active' : ''}`}
            onClick={() => setActiveTab('data')}
          >
            Data &amp; Training
          </button>
        </div>

        <div className="settings-modal-body">
          {activeTab === 'general' && (
            <>
              <div className="settings-field">
                <div className="settings-field-header">
                  <label htmlFor="system-prompt-input" className="settings-label">
                    System Prompt
                  </label>
                  <button
                    type="button"
                    className="settings-reset-link"
                    onClick={onResetSystemPrompt}
                  >
                    Reset to default
                  </button>
                </div>
                <textarea
                  id="system-prompt-input"
                  className="settings-textarea"
                  rows={4}
                  value={settings.systemPrompt}
                  onChange={(e) => onUpdateSettings({ systemPrompt: e.target.value })}
                  placeholder="Enter custom instructions for Kora..."
                />
              </div>

              <div className="settings-field">
                <div className="settings-field-header">
                  <label htmlFor="temperature-slider" className="settings-label">
                    Creativity (Temperature)
                  </label>
                  <span className="settings-value-badge">
                    {settings.temperature.toFixed(1)}
                  </span>
                </div>
                <input
                  id="temperature-slider"
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.1}
                  value={settings.temperature}
                  onChange={(e) =>
                    onUpdateSettings({ temperature: parseFloat(e.target.value) })
                  }
                  className="settings-slider"
                />
                <div className="settings-slider-scale">
                  <span>0.0 (Focused)</span>
                  <span>0.7</span>
                  <span>1.2 (Creative)</span>
                </div>
              </div>

              <div className="settings-toggle-row">
                <div className="settings-toggle-info">
                  <span className="settings-label" id="auto-title-label">
                    Auto-generate chat titles
                  </span>
                  <span className="settings-helper">
                    Automatically summarize new chats after the first reply
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoGenerateTitles}
                  aria-labelledby="auto-title-label"
                  className={`settings-switch ${settings.autoGenerateTitles ? 'on' : ''}`}
                  onClick={() =>
                    onUpdateSettings({
                      autoGenerateTitles: !settings.autoGenerateTitles,
                    })
                  }
                >
                  <span className="settings-switch-thumb" />
                </button>
              </div>

              <div className="settings-divider" />

              {onOpenSetupWizard && (
                <div className="settings-toggle-row">
                  <div className="settings-toggle-info">
                    <span className="settings-label">Onboarding Checklist</span>
                    <span className="settings-helper">
                      Re-check Ollama, whisper.cpp, mflux, memory tier, and disk space
                    </span>
                  </div>
                  <button
                    type="button"
                    className="training-btn secondary"
                    onClick={() => {
                      onClose();
                      onOpenSetupWizard();
                    }}
                  >
                    <Sparkles size={13} />
                    <span>Run Setup Wizard</span>
                  </button>
                </div>
              )}

              <div className="settings-toggle-row">
                <div className="settings-toggle-info">
                  <span className="settings-label" id="auto-update-label">
                    Check for updates automatically
                  </span>
                  <span className="settings-helper">
                    Off by default for strict offline privacy. Queries GitHub releases only when enabled.
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoCheckUpdates}
                  aria-labelledby="auto-update-label"
                  className={`settings-switch ${settings.autoCheckUpdates ? 'on' : ''}`}
                  onClick={() =>
                    onUpdateSettings({
                      autoCheckUpdates: !settings.autoCheckUpdates,
                    })
                  }
                >
                  <span className="settings-switch-thumb" />
                </button>
              </div>

              {onCheckForUpdates && (
                <div className="settings-field" style={{ marginTop: -4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      type="button"
                      className="training-btn secondary"
                      disabled={checkingUpdates}
                      onClick={() => {
                        setCheckingUpdates(true);
                        setUpdateCheckMsg(null);
                        void onCheckForUpdates()
                          .then((res) => {
                            if (!res || res.offline) {
                              setUpdateCheckMsg('Offline or unable to reach GitHub releases.');
                            } else if (res.updateAvailable && res.latestVersion) {
                              setUpdateCheckMsg(`Update available: v${res.latestVersion}`);
                            } else {
                              setUpdateCheckMsg(`Up to date (v${res.currentVersion}).`);
                            }
                          })
                          .finally(() => setCheckingUpdates(false));
                      }}
                    >
                      <RefreshCw size={13} className={checkingUpdates ? 'spin-icon' : undefined} />
                      <span>Check for updates</span>
                    </button>
                    {updateCheckMsg && (
                      <span className="settings-helper">{updateCheckMsg}</span>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === 'memory' && (
            <div className="memory-section">
              <div className="settings-toggle-row">
                <div className="settings-toggle-info">
                  <span className="settings-label" id="auto-memory-label">
                    Auto-save memories from conversations
                  </span>
                  <span className="settings-helper">
                    Quietly remember durable project, stack, and preference facts across chats
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoMemoryEnabled}
                  aria-labelledby="auto-memory-label"
                  className={`settings-switch ${settings.autoMemoryEnabled ? 'on' : ''}`}
                  onClick={() =>
                    onUpdateSettings({
                      autoMemoryEnabled: !settings.autoMemoryEnabled,
                    })
                  }
                >
                  <span className="settings-switch-thumb" />
                </button>
              </div>

              <div className="memory-add-row">
                <select
                  className="memory-category-select"
                  value={newMemoryCategory}
                  onChange={(e) => setNewMemoryCategory(e.target.value as MemoryCategory)}
                  aria-label="Memory category"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  className="memory-add-input"
                  placeholder="Add a memory (e.g. Prefers TypeScript and SQLite)"
                  value={newMemoryText}
                  onChange={(e) => setNewMemoryText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddMemorySubmit();
                    }
                  }}
                  aria-label="New memory content"
                />
                <button
                  type="button"
                  className="training-btn"
                  onClick={() => {
                    void handleAddMemorySubmit();
                  }}
                  disabled={!newMemoryText.trim()}
                >
                  <Plus size={14} />
                  <span>Add</span>
                </button>
              </div>

              <div className="memory-list" role="list">
                {memories.length === 0 ? (
                  <div className="training-saved-empty">
                    No saved memories yet. Add one above or chat with auto-save enabled.
                  </div>
                ) : (
                  memories.map((mem) => {
                    const isEditing = editingMemId === mem.id;
                    return (
                      <div key={mem.id} role="listitem" className="memory-item">
                        <div className="memory-item-main">
                          <span className={`memory-cat-badge ${mem.category}`}>
                            {mem.category}
                          </span>
                          {isEditing ? (
                            <input
                              type="text"
                              className="recent-rename-input"
                              value={editingMemText}
                              onChange={(e) => setEditingMemText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleCommitMemoryEdit(mem.id);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingMemId(null);
                                }
                              }}
                              autoFocus
                              aria-label="Edit memory"
                            />
                          ) : (
                            <span
                              className={`memory-item-text ${
                                !mem.enabled ? 'muted' : ''
                              }`}
                            >
                              {mem.content}
                            </span>
                          )}
                        </div>

                        <div className="memory-item-actions">
                          {isEditing ? (
                            <button
                              type="button"
                              className="recent-action-btn"
                              onClick={() => {
                                void handleCommitMemoryEdit(mem.id);
                              }}
                              title="Save memory"
                              aria-label="Save memory"
                            >
                              <Check size={14} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="recent-action-btn"
                              onClick={() => {
                                setEditingMemId(mem.id);
                                setEditingMemText(mem.content);
                              }}
                              title="Edit memory"
                              aria-label="Edit memory"
                            >
                              <Pencil size={13} />
                            </button>
                          )}

                          <button
                            type="button"
                            role="switch"
                            aria-checked={mem.enabled}
                            className={`settings-switch mini ${mem.enabled ? 'on' : ''}`}
                            onClick={() => {
                              void onUpdateMemory(mem.id, { enabled: !mem.enabled });
                            }}
                            title={mem.enabled ? 'Disable memory' : 'Enable memory'}
                            aria-label={mem.enabled ? 'Disable memory' : 'Enable memory'}
                          >
                            <span className="settings-switch-thumb" />
                          </button>

                          <button
                            type="button"
                            className="recent-action-btn delete"
                            onClick={() => {
                              void onDeleteMemory(mem.id);
                            }}
                            title="Delete memory"
                            aria-label="Delete memory"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {activeTab === 'tools' && (
            <div className="tools-settings-section">
              <div className="tools-settings-card">
                <div className="settings-field-header">
                  <span className="settings-label">Notes Folder (Read-only)</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.toolsNotesEnabled && Boolean(settings.notesFolderPath.trim())}
                    aria-label="Enable local notes search"
                    className={`settings-switch mini ${
                      settings.toolsNotesEnabled && settings.notesFolderPath.trim() ? 'on' : ''
                    }`}
                    onClick={() =>
                      onUpdateSettings({
                        toolsNotesEnabled: !settings.toolsNotesEnabled,
                      })
                    }
                  >
                    <span className="settings-switch-thumb" />
                  </button>
                </div>
                <div className="tools-input-row">
                  <input
                    type="text"
                    className="tools-text-input"
                    value={settings.notesFolderPath}
                    onChange={(e) => {
                      const nextPath = e.target.value;
                      onUpdateSettings({
                        notesFolderPath: nextPath,
                        ...(nextPath.trim() ? { toolsNotesEnabled: true } : {}),
                      });
                    }}
                    placeholder="/Users/you/Documents/Notes"
                    aria-label="Notes folder path"
                  />
                  <button
                    type="button"
                    className="training-btn secondary"
                    disabled={browsingNotes}
                    onClick={async () => {
                      setBrowsingNotes(true);
                      try {
                        const res = await fetch('/api/tools/notes/browse', { method: 'POST' });
                        const data = (await res.json()) as {
                          canceled?: boolean;
                          path?: string;
                          valid?: boolean;
                          count?: number;
                          error?: string;
                        };
                        if (!data.canceled && data.path) {
                          onUpdateSettings({
                            notesFolderPath: data.path,
                            toolsNotesEnabled: true,
                          });
                          setNotesStats({
                            valid: data.valid ?? true,
                            count: data.count ?? 0,
                            error: data.error,
                          });
                        } else if (data.error) {
                          setNotesStats({ valid: false, count: 0, error: data.error });
                        }
                      } catch {
                        // Ignore browse errors
                      } finally {
                        setBrowsingNotes(false);
                      }
                    }}
                  >
                    <FolderOpen size={14} />
                    <span>{browsingNotes ? 'Choosing…' : 'Browse'}</span>
                  </button>
                </div>
                <div className="settings-helper">
                  {notesStats
                    ? notesStats.valid
                      ? `${notesStats.count} note file(s) indexed (.md, .txt, .csv, .json)`
                      : notesStats.error
                    : 'Allowlisted read-only access for search_notes and read_note.'}
                </div>
              </div>

              <div className="tools-settings-card">
                <div className="settings-toggle-row">
                  <div className="settings-toggle-info">
                    <span className="settings-label" id="cal-tools-label">
                      Calendar &amp; Reminders (macOS)
                    </span>
                    <span className="settings-helper">
                      Read-only Apple Events access (off by default)
                    </span>
                  </div>
                  <div className="tools-inline-controls">
                    <button
                      type="button"
                      className="training-btn secondary"
                      disabled={testingMacPerm}
                      onClick={async () => {
                        setTestingMacPerm(true);
                        try {
                          const res = await fetch('/api/tools/macos/test', {
                            method: 'POST',
                          });
                          const data = await res.json();
                          setMacPermStatus(data);
                        } catch {
                          setMacPermStatus({
                            ok: false,
                            calendar: { ok: false, message: 'Permission test failed.' },
                          });
                        } finally {
                          setTestingMacPerm(false);
                        }
                      }}
                    >
                      {testingMacPerm ? 'Testing…' : 'Test Permissions'}
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.toolsCalendarEnabled}
                      aria-labelledby="cal-tools-label"
                      className={`settings-switch mini ${
                        settings.toolsCalendarEnabled ? 'on' : ''
                      }`}
                      onClick={() =>
                        onUpdateSettings({
                          toolsCalendarEnabled: !settings.toolsCalendarEnabled,
                        })
                      }
                    >
                      <span className="settings-switch-thumb" />
                    </button>
                  </div>
                </div>
                {macPermStatus && (
                  <div className={`tools-status-msg ${macPermStatus.ok ? 'ok' : 'err'}`}>
                    {macPermStatus.calendar && (
                      <div>Calendar: {macPermStatus.calendar.message}</div>
                    )}
                    {macPermStatus.reminders && (
                      <div>Reminders: {macPermStatus.reminders.message}</div>
                    )}
                  </div>
                )}
              </div>

              <div className="tools-settings-card">
                <div className="settings-field-header">
                  <span className="settings-label">Web Search (Local SearXNG)</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.toolsWebSearchEnabled}
                    aria-label="Enable Web Search via SearXNG"
                    className={`settings-switch mini ${
                      settings.toolsWebSearchEnabled ? 'on' : ''
                    }`}
                    onClick={() =>
                      onUpdateSettings({
                        toolsWebSearchEnabled: !settings.toolsWebSearchEnabled,
                      })
                    }
                  >
                    <span className="settings-switch-thumb" />
                  </button>
                </div>
                <div className="tools-input-row">
                  <input
                    type="url"
                    className="tools-text-input"
                    value={settings.searxngUrl}
                    onChange={(e) => {
                      setWebTestStatus(null);
                      onUpdateSettings({ searxngUrl: e.target.value });
                    }}
                    placeholder="http://localhost:8080"
                    aria-label="SearXNG base URL"
                  />
                  <button
                    type="button"
                    className="training-btn secondary"
                    disabled={testingWeb}
                    onClick={async () => {
                      setTestingWeb(true);
                      try {
                        const res = await fetch('/api/tools/websearch/test', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ searxngUrl: settings.searxngUrl }),
                        });
                        const data = (await res.json()) as { ok: boolean; message: string };
                        setWebTestStatus(data);
                      } catch {
                        setWebTestStatus({
                          ok: false,
                          message: 'Unable to reach SearXNG.',
                        });
                      } finally {
                        setTestingWeb(false);
                      }
                    }}
                  >
                    {testingWeb ? 'Testing…' : 'Test Connection'}
                  </button>
                </div>
                {webTestStatus ? (
                  <div className={`tools-status-msg ${webTestStatus.ok ? 'ok' : 'err'}`}>
                    {webTestStatus.message}
                  </div>
                ) : (
                  <div className="settings-helper">
                    Off by default. Requires <code>json</code> enabled under{' '}
                    <code>search.formats</code> in SearXNG <code>settings.yml</code>.
                  </div>
                )}
              </div>

              <div className="tools-settings-card">
                <div className="settings-field-header">
                  <span className="settings-label">
                    <Plug size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                    MCP Servers ({mcpServers.length})
                  </span>
                  <button
                    type="button"
                    className="training-btn"
                    onClick={() => {
                      setEditingMcpId(null);
                      setMcpName('');
                      setMcpTransport('stdio');
                      setMcpCommand('');
                      setMcpArgsText('');
                      setMcpEnvText('');
                      setMcpUrl('');
                      setMcpAskBeforeRunning(false);
                      setMcpEnabled(true);
                      setMcpError(null);
                      setMcpFormOpen(true);
                    }}
                  >
                    <Plus size={14} />
                    <span>Add Server</span>
                  </button>
                </div>

                {mcpFormOpen && (
                  <div className="mcp-form-box">
                    <div className="mcp-form-grid">
                      <label className="mcp-field-label">
                        <span>Name</span>
                        <input
                          type="text"
                          className="tools-text-input"
                          value={mcpName}
                          onChange={(e) => setMcpName(e.target.value)}
                          placeholder="Filesystem / Git / Local Docs"
                        />
                      </label>
                      <label className="mcp-field-label">
                        <span>Transport</span>
                        <select
                          className="tools-text-input"
                          value={mcpTransport}
                          onChange={(e) =>
                            setMcpTransport(e.target.value as McpTransportType)
                          }
                        >
                          <option value="stdio">stdio (local process)</option>
                          <option value="http">http (Streamable HTTP)</option>
                        </select>
                      </label>
                    </div>

                    {mcpTransport === 'stdio' ? (
                      <>
                        <label className="mcp-field-label">
                          <span>Command</span>
                          <input
                            type="text"
                            className="tools-text-input"
                            value={mcpCommand}
                            onChange={(e) => setMcpCommand(e.target.value)}
                            placeholder="npx"
                          />
                        </label>
                        <label className="mcp-field-label">
                          <span>Arguments</span>
                          <input
                            type="text"
                            className="tools-text-input"
                            value={mcpArgsText}
                            onChange={(e) => setMcpArgsText(e.target.value)}
                            placeholder="-y @modelcontextprotocol/server-filesystem /Users/you/Notes"
                          />
                        </label>
                        <label className="mcp-field-label">
                          <span>Environment (optional KEY=VALUE lines)</span>
                          <textarea
                            className="settings-textarea"
                            rows={2}
                            value={mcpEnvText}
                            onChange={(e) => setMcpEnvText(e.target.value)}
                            placeholder="NODE_ENV=production"
                          />
                        </label>
                      </>
                    ) : (
                      <label className="mcp-field-label">
                        <span>Server URL</span>
                        <input
                          type="url"
                          className="tools-text-input"
                          value={mcpUrl}
                          onChange={(e) => setMcpUrl(e.target.value)}
                          placeholder="http://localhost:8000/mcp"
                        />
                      </label>
                    )}

                    <div className="mcp-form-checks">
                      <label className="mcp-check-label">
                        <input
                          type="checkbox"
                          checked={mcpAskBeforeRunning}
                          onChange={(e) => setMcpAskBeforeRunning(e.target.checked)}
                        />
                        <span>Ask before running tools from this server</span>
                      </label>
                      <label className="mcp-check-label">
                        <input
                          type="checkbox"
                          checked={mcpEnabled}
                          onChange={(e) => setMcpEnabled(e.target.checked)}
                        />
                        <span>Enable and connect now</span>
                      </label>
                    </div>

                    {mcpError && (
                      <div className="tools-status-msg err">{mcpError}</div>
                    )}

                    <div className="mcp-form-actions">
                      <button
                        type="button"
                        className="training-btn secondary"
                        onClick={() => {
                          setMcpFormOpen(false);
                          setEditingMcpId(null);
                          setMcpError(null);
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="training-btn"
                        disabled={mcpSaving}
                        onClick={async () => {
                          setMcpSaving(true);
                          setMcpError(null);
                          try {
                            const payload: McpServerInput = {
                              name: mcpName.trim(),
                              transport: mcpTransport,
                              command: mcpCommand.trim(),
                              args: parseArgsString(mcpArgsText),
                              env: parseEnvLines(mcpEnvText),
                              url: mcpUrl.trim(),
                              askBeforeRunning: mcpAskBeforeRunning,
                              enabled: mcpEnabled,
                            };
                            if (editingMcpId) {
                              await onUpdateMcpServer(editingMcpId, payload);
                            } else {
                              await onCreateMcpServer(payload);
                            }
                            setMcpFormOpen(false);
                            setEditingMcpId(null);
                          } catch (err) {
                            setMcpError(
                              err instanceof Error ? err.message : 'Failed to save MCP server.'
                            );
                          } finally {
                            setMcpSaving(false);
                          }
                        }}
                      >
                        {mcpSaving ? 'Saving…' : editingMcpId ? 'Save Changes' : 'Add & Connect'}
                      </button>
                    </div>
                  </div>
                )}

                {mcpServers.length === 0 ? (
                  <div className="training-saved-empty">
                    No MCP servers configured yet. Click &quot;Add Server&quot; to connect a local stdio or HTTP MCP server.
                  </div>
                ) : (
                  <div className="mcp-server-list">
                    {mcpServers.map((srv) => {
                      const toolsOpen = expandedMcpTools.has(srv.id);
                      return (
                        <div key={srv.id} className="mcp-server-card">
                          <div className="mcp-server-top">
                            <div className="mcp-server-info">
                              <div className="mcp-server-title-row">
                                <span
                                  className={`mcp-status-dot ${
                                    !srv.enabled
                                      ? 'off'
                                      : srv.status === 'connected'
                                      ? 'connected'
                                      : srv.status === 'connecting'
                                      ? 'connecting'
                                      : 'error'
                                  }`}
                                />
                                <span className="mcp-server-name">{srv.name}</span>
                                <span className="mcp-transport-badge">
                                  {srv.transport}
                                </span>
                                <span className="mcp-tool-count">
                                  {srv.toolCount} tool{srv.toolCount === 1 ? '' : 's'}
                                </span>
                              </div>
                              <div className="mcp-server-sub">
                                {srv.transport === 'http'
                                  ? srv.url
                                  : [srv.command, ...(srv.args || [])].join(' ')}
                              </div>
                              {srv.error && (
                                <div className="tools-status-msg err">{srv.error}</div>
                              )}
                            </div>

                            <div className="mcp-server-actions">
                              <button
                                type="button"
                                className={`mcp-ask-pill ${
                                  srv.askBeforeRunning ? 'active' : ''
                                }`}
                                title="Require approval before running tools on this server"
                                onClick={() => {
                                  void onUpdateMcpServer(srv.id, {
                                    askBeforeRunning: !srv.askBeforeRunning,
                                  });
                                }}
                              >
                                Ask
                              </button>
                              <button
                                type="button"
                                className="recent-action-btn"
                                title="Reconnect MCP server"
                                aria-label={`Reconnect ${srv.name}`}
                                onClick={() => {
                                  void onReconnectMcpServer(srv.id);
                                }}
                              >
                                <RefreshCw size={13} />
                              </button>
                              <button
                                type="button"
                                className="recent-action-btn"
                                title="Edit MCP server"
                                aria-label={`Edit ${srv.name}`}
                                onClick={() => {
                                  setEditingMcpId(srv.id);
                                  setMcpName(srv.name);
                                  setMcpTransport(srv.transport);
                                  setMcpCommand(srv.command);
                                  setMcpArgsText((srv.args || []).join(' '));
                                  setMcpEnvText(formatEnvLines(srv.env || {}));
                                  setMcpUrl(srv.url);
                                  setMcpAskBeforeRunning(srv.askBeforeRunning);
                                  setMcpEnabled(srv.enabled);
                                  setMcpError(null);
                                  setMcpFormOpen(true);
                                }}
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={srv.enabled}
                                aria-label={`Enable ${srv.name}`}
                                className={`settings-switch mini ${srv.enabled ? 'on' : ''}`}
                                onClick={() => {
                                  void onUpdateMcpServer(srv.id, {
                                    enabled: !srv.enabled,
                                  });
                                }}
                              >
                                <span className="settings-switch-thumb" />
                              </button>
                              <button
                                type="button"
                                className="recent-action-btn delete"
                                title="Delete MCP server"
                                aria-label={`Delete ${srv.name}`}
                                onClick={() => {
                                  void onDeleteMcpServer(srv.id);
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>

                          {srv.tools.length > 0 && (
                            <div className="mcp-tools-collapse">
                              <button
                                type="button"
                                className="mcp-tools-toggle"
                                onClick={() => {
                                  setExpandedMcpTools((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(srv.id)) next.delete(srv.id);
                                    else next.add(srv.id);
                                    return next;
                                  });
                                }}
                              >
                                <span>Discovered tools ({srv.tools.length})</span>
                                {toolsOpen ? (
                                  <ChevronUp size={13} />
                                ) : (
                                  <ChevronDown size={13} />
                                )}
                              </button>
                              {toolsOpen && (
                                <div className="mcp-discovered-list">
                                  {srv.tools.map((t) => {
                                    const askTool = (srv.askTools || []).includes(t.name);
                                    return (
                                      <div key={t.namespacedName} className="mcp-discovered-item">
                                        <div className="mcp-discovered-meta">
                                          <code className="mcp-discovered-name">{t.name}</code>
                                          {t.description && (
                                            <span className="mcp-discovered-desc">
                                              {t.description}
                                            </span>
                                          )}
                                        </div>
                                        <button
                                          type="button"
                                          className={`mcp-ask-pill small ${
                                            srv.askBeforeRunning || askTool ? 'active' : ''
                                          }`}
                                          disabled={srv.askBeforeRunning}
                                          title={
                                            srv.askBeforeRunning
                                              ? 'Server-wide approval enabled'
                                              : 'Require approval before calling this tool'
                                          }
                                          onClick={() => {
                                            const current = srv.askTools || [];
                                            const next = askTool
                                              ? current.filter((n) => n !== t.name)
                                              : [...current, t.name];
                                            void onUpdateMcpServer(srv.id, {
                                              askTools: next,
                                            });
                                          }}
                                        >
                                          Ask
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'voice' && (
            <div className="tools-settings-section">
              <div className="tools-settings-card">
                <div className="settings-field-header">
                  <span className="settings-label">
                    <Mic size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                    Speech-to-Text (whisper.cpp)
                  </span>
                  <span
                    className={`voice-pill-badge ${
                      voiceStatus?.whisper.cliFound ? 'ok' : 'err'
                    }`}
                  >
                    {loadingVoiceStatus && !voiceStatus
                      ? 'Checking…'
                      : voiceStatus?.whisper.cliFound
                      ? 'whisper-cli detected'
                      : 'whisper-cli missing'}
                  </span>
                </div>

                {voiceStatus && !voiceStatus.whisper.cliFound && (
                  <div className="tools-status-msg err">
                    Install locally via Homebrew: <code>brew install whisper-cpp</code>
                  </div>
                )}

                <label className="mcp-field-label">
                  <span>STT Model Path</span>
                  {voiceStatus?.whisper.models && voiceStatus.whisper.models.length > 0 && (
                    <select
                      className="tools-text-input"
                      value={
                        voiceStatus.whisper.models.some(
                          (m) =>
                            m.displayPath === settings.voiceSttModelPath ||
                            m.path === settings.voiceSttModelPath
                        )
                          ? settings.voiceSttModelPath
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          onUpdateSettings({ voiceSttModelPath: e.target.value });
                        }
                      }}
                    >
                      {voiceStatus.whisper.models.map((m) => (
                        <option key={m.path} value={m.displayPath}>
                          {m.filename} ({(m.sizeBytes / (1024 * 1024)).toFixed(0)} MB)
                        </option>
                      ))}
                      <option value="__custom__">Custom path…</option>
                    </select>
                  )}
                  <input
                    type="text"
                    className="tools-text-input"
                    value={settings.voiceSttModelPath}
                    onChange={(e) =>
                      onUpdateSettings({ voiceSttModelPath: e.target.value })
                    }
                    placeholder="~/.kora/models/ggml-base.en.bin"
                    aria-label="Whisper model file path"
                  />
                </label>

                <div className="settings-helper">
                  {voiceStatus?.whisper.modelExists
                    ? `Model ready (${voiceStatus.whisper.configuredModelPath}).`
                    : 'Model file not found yet. Place ggml-*.bin models in ~/.kora/models/.'}
                </div>

                <div className="settings-toggle-row">
                  <div className="settings-toggle-info">
                    <span className="settings-label" id="auto-send-voice-label">
                      Auto-send after dictation
                    </span>
                    <span className="settings-helper">
                      Automatically submit transcribed speech without reviewing first
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.voiceAutoSend}
                    aria-labelledby="auto-send-voice-label"
                    className={`settings-switch mini ${settings.voiceAutoSend ? 'on' : ''}`}
                    onClick={() =>
                      onUpdateSettings({ voiceAutoSend: !settings.voiceAutoSend })
                    }
                  >
                    <span className="settings-switch-thumb" />
                  </button>
                </div>
              </div>

              <div className="tools-settings-card">
                <div className="settings-field-header">
                  <span className="settings-label">
                    <Volume2 size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                    Read Aloud (Text-to-Speech)
                  </span>
                </div>

                <label className="mcp-field-label">
                  <span>TTS Engine</span>
                  <select
                    className="tools-text-input"
                    value={settings.voiceTtsEngine}
                    onChange={(e) => {
                      const nextEngine = e.target.value as TtsEngine;
                      onUpdateSettings({
                        voiceTtsEngine: nextEngine,
                        voiceTtsVoice: nextEngine === 'kokoro' ? 'af_heart' : '',
                      });
                    }}
                  >
                    <option value="macos">macOS System Voice (Instant / Zero Download)</option>
                    <option value="kokoro">Kokoro-82M (Natural Local AI Voice)</option>
                  </select>
                </label>

                {settings.voiceTtsEngine === 'kokoro' && (
                  <div className="kokoro-init-box">
                    <div className="settings-helper">
                      First use downloads &amp; caches ~82M weights locally, then runs 100% offline.
                    </div>
                    <div className="tools-inline-controls">
                      <button
                        type="button"
                        className="training-btn secondary"
                        disabled={initializingKokoro || voiceStatus?.tts.kokoro.initialized}
                        onClick={async () => {
                          setInitializingKokoro(true);
                          setKokoroMsg(null);
                          try {
                            const res = await fetch('/api/voice/kokoro/init', {
                              method: 'POST',
                            });
                            const data = (await res.json()) as {
                              initialized?: boolean;
                              error?: string;
                            };
                            if (!res.ok) {
                              throw new Error(data.error || 'Kokoro initialization failed.');
                            }
                            setKokoroMsg('Kokoro-82M weights cached & ready offline.');
                            fetchVoiceStatus();
                          } catch (err) {
                            setKokoroMsg(
                              err instanceof Error ? err.message : 'Failed to initialize Kokoro.'
                            );
                          } finally {
                            setInitializingKokoro(false);
                          }
                        }}
                      >
                        {initializingKokoro ? (
                          <>
                            <Loader2 size={13} className="spin-icon" />
                            <span>Loading weights…</span>
                          </>
                        ) : voiceStatus?.tts.kokoro.initialized ? (
                          <>
                            <Check size={13} />
                            <span>Kokoro Ready</span>
                          </>
                        ) : (
                          <span>Initialize / Warm Up Kokoro</span>
                        )}
                      </button>
                    </div>
                    {kokoroMsg && <div className="settings-helper">{kokoroMsg}</div>}
                  </div>
                )}

                <label className="mcp-field-label">
                  <span>Voice</span>
                  <select
                    className="tools-text-input"
                    value={settings.voiceTtsVoice}
                    onChange={(e) => onUpdateSettings({ voiceTtsVoice: e.target.value })}
                  >
                    {settings.voiceTtsEngine === 'kokoro' ? (
                      (voiceStatus?.tts.kokoro.voices || []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.gender || v.language})
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="">System Default macOS Voice</option>
                        {(voiceStatus?.tts.macVoices || []).map((v) => (
                          <option key={`${v.name}-${v.locale}`} value={v.name}>
                            {v.name} ({v.locale})
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </label>

                <div className="settings-field">
                  <div className="settings-field-header">
                    <label htmlFor="voice-speed-slider" className="settings-label">
                      Speech Speed
                    </label>
                    <span className="settings-value-badge">
                      {settings.voiceTtsSpeed.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    id="voice-speed-slider"
                    type="range"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={settings.voiceTtsSpeed}
                    onChange={(e) =>
                      onUpdateSettings({ voiceTtsSpeed: parseFloat(e.target.value) })
                    }
                    className="settings-slider"
                  />
                  <div className="settings-slider-scale">
                    <span>0.75×</span>
                    <span>1.0×</span>
                    <span>1.5×</span>
                  </div>
                </div>

                <div className="tools-inline-controls">
                  <button
                    type="button"
                    className="training-btn secondary"
                    onClick={async () => {
                      if (testingVoice && testAudioRef.current) {
                        testAudioRef.current.pause();
                        testAudioRef.current = null;
                        setTestingVoice(false);
                        return;
                      }
                      setTestingVoice(true);
                      try {
                        const res = await fetch('/api/voice/speak', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            text: 'Hello, I am Kora running completely offline on your device.',
                            engine: settings.voiceTtsEngine,
                            voice: settings.voiceTtsVoice,
                            speed: settings.voiceTtsSpeed,
                          }),
                        });
                        if (!res.ok) throw new Error('Test voice failed');
                        const blob = await res.blob();
                        const url = URL.createObjectURL(blob);
                        testUrlRef.current = url;
                        const audio = new Audio(url);
                        testAudioRef.current = audio;
                        audio.onended = () => {
                          setTestingVoice(false);
                          if (testUrlRef.current) {
                            URL.revokeObjectURL(testUrlRef.current);
                            testUrlRef.current = null;
                          }
                        };
                        await audio.play();
                      } catch {
                        setTestingVoice(false);
                      }
                    }}
                  >
                    {testingVoice ? <Square size={13} /> : <Volume2 size={14} />}
                    <span>{testingVoice ? 'Stop Test' : 'Test Voice'}</span>
                  </button>
                </div>

                <div className="settings-toggle-row">
                  <div className="settings-toggle-info">
                    <span className="settings-label" id="auto-read-label">
                      Auto-read new replies aloud
                    </span>
                    <span className="settings-helper">
                      Automatically speak Kora&apos;s answer when a reply finishes
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.voiceAutoRead}
                    aria-labelledby="auto-read-label"
                    className={`settings-switch mini ${settings.voiceAutoRead ? 'on' : ''}`}
                    onClick={() =>
                      onUpdateSettings({ voiceAutoRead: !settings.voiceAutoRead })
                    }
                  >
                    <span className="settings-switch-thumb" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'images' && (
            <div className="tools-settings-stack">
              <div className="tools-settings-card">
                <div className="settings-field-header">
                  <span className="settings-label">
                    <ImageIcon size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                    Local Runtime (mflux / Apple Silicon MLX)
                  </span>
                  <button
                    type="button"
                    className="settings-reset-link"
                    onClick={fetchImageStatus}
                  >
                    {loadingImageStatus ? 'Checking…' : 'Refresh'}
                  </button>
                </div>

                <div className="voice-status-box">
                  <div className="voice-status-row">
                    <span>mflux CLI:</span>
                    <span className={imageStatus?.mfluxInstalled ? 'voice-ok' : 'voice-warn'}>
                      {imageStatus?.mfluxInstalled
                        ? `Installed${imageStatus.mfluxVersion ? ` (v${imageStatus.mfluxVersion})` : ''}`
                        : 'Not detected (install via uv tool install mflux)'}
                    </span>
                  </div>
                  {imageStatus && (
                    <div className="voice-status-row">
                      <span>Unified Memory:</span>
                      <span>
                        {imageStatus.totalRamGb} GB
                        {imageStatus.totalRamGb <= 16
                          ? ' · 16 GB tuning active (Q4 + Low-RAM)'
                          : ' · High memory headroom'}
                      </span>
                    </div>
                  )}
                </div>

                <label className="mcp-field-label">
                  <span>Active Image Provider</span>
                  <select
                    className="tools-text-input"
                    value={settings.imageProvider}
                    onChange={(e) =>
                      onUpdateSettings({ imageProvider: e.target.value as ImageProvider })
                    }
                  >
                    <option value="local-mflux">
                      Local mflux (100% Offline Apple Silicon)
                    </option>
                    <option value="gemini-api">
                      Gemini Nano Banana 3 (Cloud BYOK · Paid Tier)
                    </option>
                  </select>
                </label>
              </div>

              {settings.imageProvider === 'local-mflux' ? (
                <div className="tools-settings-card">
                  <div className="settings-field-header">
                    <span className="settings-label">Model &amp; 16 GB Memory Tuning</span>
                  </div>

                  <label className="mcp-field-label">
                    <span>Model Preset or HuggingFace Repo</span>
                    <select
                      className="tools-text-input"
                      value={
                        settings.imageModel === 'mflux-community/flux2-klein-4b-mflux-q4' ||
                        settings.imageModel === 'z-image-turbo' ||
                        settings.imageModel === 'flux3-image-klein'
                          ? settings.imageModel
                          : '__custom__'
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          onUpdateSettings({
                            imageModel: 'flux2-klein-4b',
                            imageBaseModel: 'flux2-klein-4b',
                          });
                        } else if (val === 'mflux-community/flux2-klein-4b-mflux-q4') {
                          onUpdateSettings({
                            imageModel: 'mflux-community/flux2-klein-4b-mflux-q4',
                            imageBaseModel: 'flux2-klein-4b',
                            imageSteps: 4,
                          });
                        } else {
                          const defaultSteps =
                            val === 'z-image-turbo' ? 9 : val === 'flux3-image-klein' ? 16 : 4;
                          onUpdateSettings({
                            imageModel: val,
                            imageBaseModel: val,
                            imageSteps: defaultSteps,
                          });
                        }
                      }}
                    >
                      <option value="mflux-community/flux2-klein-4b-mflux-q4">
                        FLUX.2 Klein 4B (Q4 Pre-quantized) — Generate + Edit (Default · 16 GB)
                      </option>
                      <option value="z-image-turbo">
                        Z-Image Turbo (6B) — Fast Text-to-Image (16 GB)
                      </option>
                      <option value="flux3-image-klein">
                        FLUX 3 Image Klein — Generate + Edit (Requires 24 GB+ RAM)
                      </option>
                      <option value="__custom__">Custom Local Path / HuggingFace Repo</option>
                    </select>
                  </label>

                  {settings.imageModel !== 'mflux-community/flux2-klein-4b-mflux-q4' &&
                    settings.imageModel !== 'z-image-turbo' &&
                    settings.imageModel !== 'flux3-image-klein' && (
                      <div className="mcp-grid-2">
                        <label className="mcp-field-label">
                          <span>Custom Model Path / Repo</span>
                          <input
                            type="text"
                            className="tools-text-input"
                            value={settings.imageModel}
                            onChange={(e) =>
                              onUpdateSettings({ imageModel: e.target.value })
                            }
                            placeholder="mflux-community/flux2-klein-4b-mflux-q4"
                          />
                        </label>
                        <label className="mcp-field-label">
                          <span>--base-model</span>
                          <select
                            className="tools-text-input"
                            value={settings.imageBaseModel}
                            onChange={(e) =>
                              onUpdateSettings({ imageBaseModel: e.target.value })
                            }
                          >
                            <option value="flux2-klein-4b">flux2-klein-4b</option>
                            <option value="z-image-turbo">z-image-turbo</option>
                            <option value="flux3-image-klein">flux3-image-klein</option>
                          </select>
                        </label>
                      </div>
                    )}

                  <div className="mcp-grid-2">
                    <label className="mcp-field-label">
                      <span>Quantization (-q)</span>
                      <select
                        className="tools-text-input"
                        value={settings.imageQuantize}
                        onChange={(e) =>
                          onUpdateSettings({ imageQuantize: Number(e.target.value) })
                        }
                      >
                        <option value={4}>4-bit (Recommended for 16 GB)</option>
                        <option value={8}>8-bit (Higher quality)</option>
                        <option value={0}>Full precision (None)</option>
                      </select>
                    </label>

                    <label className="mcp-field-label">
                      <span>Default Quality</span>
                      <select
                        className="tools-text-input"
                        value={settings.imageQualityPreset}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageQualityPreset: e.target.value as ImageQualityPreset,
                          })
                        }
                      >
                        <option value="draft">Draft (512px)</option>
                        <option value="balanced">Balanced (768px)</option>
                        <option value="sharp">Sharp (1024px)</option>
                      </select>
                    </label>
                  </div>

                  <div className="mcp-grid-2">
                    <label className="mcp-field-label">
                      <span>Default Aspect Ratio</span>
                      <select
                        className="tools-text-input"
                        value={settings.imageAspectRatio}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageAspectRatio: e.target.value as ImageAspectRatio,
                          })
                        }
                      >
                        <option value="1:1">1:1 Square</option>
                        <option value="16:9">16:9 Landscape</option>
                        <option value="9:16">9:16 Portrait</option>
                        <option value="4:3">4:3 Photo</option>
                        <option value="3:4">3:4 Editorial</option>
                      </select>
                    </label>

                    <label className="mcp-field-label">
                      <span>Steps ({settings.imageSteps})</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        className="tools-text-input"
                        value={settings.imageSteps}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageSteps: Math.max(1, Math.min(50, Number(e.target.value) || 4)),
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="mcp-grid-2">
                    <label className="mcp-field-label">
                      <span>MLX Cache Limit (GB)</span>
                      <input
                        type="number"
                        min={2}
                        max={64}
                        className="tools-text-input"
                        value={settings.imageMlxCacheLimitGb}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageMlxCacheLimitGb: Math.max(
                              2,
                              Math.min(64, Number(e.target.value) || 8)
                            ),
                          })
                        }
                      />
                    </label>

                    <label className="mcp-field-label">
                      <span>VAE Tile Size (FLUX.2)</span>
                      <select
                        className="tools-text-input"
                        value={settings.imageVaeTileSize ?? ''}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageVaeTileSize: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                      >
                        <option value="">Off</option>
                        <option value="512">512px</option>
                        <option value="256">256px (Ultra low memory)</option>
                      </select>
                    </label>
                  </div>

                  <div className="settings-toggle-row">
                    <div className="settings-toggle-info">
                      <span className="settings-label">Low-RAM Mode (--low-ram)</span>
                      <span className="settings-helper">
                        Prevents memory spikes on 16 GB unified memory Macs (enabled by default)
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.imageLowRam}
                      className={`settings-switch mini ${settings.imageLowRam ? 'on' : ''}`}
                      onClick={() => onUpdateSettings({ imageLowRam: !settings.imageLowRam })}
                    >
                      <span className="settings-switch-thumb" />
                    </button>
                  </div>

                  <div className="settings-toggle-row">
                    <div className="settings-toggle-info">
                      <span className="settings-label">Small Text Encoder (--small-text-encoder)</span>
                      <span className="settings-helper">
                        Uses compact Qwen3-0.6B encoder (recommended for 16 GB; reuses cached weights)
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.imageSmallTextEncoder}
                      className={`settings-switch mini ${
                        settings.imageSmallTextEncoder ? 'on' : ''
                      }`}
                      onClick={() =>
                        onUpdateSettings({
                          imageSmallTextEncoder: !settings.imageSmallTextEncoder,
                        })
                      }
                    >
                      <span className="settings-switch-thumb" />
                    </button>
                  </div>

                  <div className="settings-toggle-row">
                    <div className="settings-toggle-info">
                      <span className="settings-label">Small VAE Decoder (--small-decoder)</span>
                      <span className="settings-helper">
                        Uses lightweight FLUX.2 decoder (recommended for 16 GB; reuses cached weights)
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.imageSmallDecoder}
                      className={`settings-switch mini ${
                        settings.imageSmallDecoder ? 'on' : ''
                      }`}
                      onClick={() =>
                        onUpdateSettings({
                          imageSmallDecoder: !settings.imageSmallDecoder,
                        })
                      }
                    >
                      <span className="settings-switch-thumb" />
                    </button>
                  </div>

                  <div className="settings-toggle-row">
                    <div className="settings-toggle-info">
                      <span className="settings-label">Strip PNG Prompt Metadata (--no-exif)</span>
                      <span className="settings-helper">
                        Keep saved PNGs clean of embedded prompt &amp; seed EXIF chunks
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.imageNoExif}
                      className={`settings-switch mini ${settings.imageNoExif ? 'on' : ''}`}
                      onClick={() => onUpdateSettings({ imageNoExif: !settings.imageNoExif })}
                    >
                      <span className="settings-switch-thumb" />
                    </button>
                  </div>

                  <div className="settings-toggle-row">
                    <div className="settings-toggle-info">
                      <span className="settings-label">Disable HF Xet (Stable Downloads)</span>
                      <span className="settings-helper">
                        Passes <code>HF_HUB_DISABLE_XET=1</code> to avoid reset/throttle stalls on large model shards
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.imageDisableHfXet}
                      className={`settings-switch mini ${settings.imageDisableHfXet ? 'on' : ''}`}
                      onClick={() =>
                        onUpdateSettings({ imageDisableHfXet: !settings.imageDisableHfXet })
                      }
                    >
                      <span className="settings-switch-thumb" />
                    </button>
                  </div>

                  <div className="tools-settings-card" style={{ marginTop: 8 }}>
                    <div className="settings-field-header">
                      <span className="settings-label">Model Cache</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {imageCache && (
                          <span className="training-counter">
                            {formatBytes(imageCache.totalCacheBytes)} total
                          </span>
                        )}
                        <button
                          type="button"
                          className="training-btn secondary"
                          disabled={loadingImageCache}
                          onClick={fetchImageCache}
                          style={{ padding: '4px 8px', fontSize: 12 }}
                        >
                          <RefreshCw
                            size={12}
                            className={loadingImageCache ? 'spin-icon' : undefined}
                          />
                          <span>Refresh</span>
                        </button>
                      </div>
                    </div>

                    {imageCache && imageCache.models.length > 0 ? (
                      <div className="cache-repo-list">
                        {imageCache.models.map((repo) => (
                          <div key={repo.repoKey} className="cache-repo-row">
                            <div className="cache-repo-meta">
                              <span className="cache-repo-name">{repo.repoId}</span>
                              <span className="settings-helper">
                                {formatBytes(repo.totalBytes)} · {repo.completeFileCount} file(s)
                                {repo.hasIncomplete && (
                                  <span className="cache-warn-inline">
                                    {' '}
                                    · <AlertTriangle size={11} style={{ verticalAlign: '-1px' }} />{' '}
                                    {repo.incompleteFiles.length} incomplete
                                  </span>
                                )}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="recent-action-btn delete"
                              title={`Delete cached weights for ${repo.repoId}`}
                              disabled={imageCache.jobRunning}
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    `Remove cached weights for ${repo.repoId} (${formatBytes(repo.totalBytes)})?`
                                  )
                                ) {
                                  return;
                                }
                                void fetch(
                                  `/api/images/cache/${encodeURIComponent(repo.repoKey)}`,
                                  { method: 'DELETE' }
                                )
                                  .then((r) => r.json())
                                  .then((d: { reclaimedBytes?: number; error?: string }) => {
                                    if (d.error) {
                                      setCacheNotice(d.error);
                                    } else {
                                      setCacheNotice(
                                        `Removed ${repo.repoId} (reclaimed ${formatBytes(d.reclaimedBytes || 0)}).`
                                      );
                                      fetchImageCache();
                                    }
                                  })
                                  .catch(() => setCacheNotice('Failed to delete cache repo.'));
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="settings-helper">
                        No Image Studio weights cached in Hugging Face Hub yet.
                      </div>
                    )}

                    <div className="training-download-group" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="training-btn secondary"
                        disabled={
                          clearingIncomplete ||
                          !imageCache?.models.some((m) => m.hasIncomplete) ||
                          Boolean(imageCache?.jobRunning)
                        }
                        onClick={() => {
                          setClearingIncomplete(true);
                          setCacheNotice(null);
                          void fetch('/api/images/cache/incomplete', { method: 'DELETE' })
                            .then((r) => r.json())
                            .then(
                              (d: {
                                removedCount?: number;
                                reclaimedBytes?: number;
                                error?: string;
                              }) => {
                                if (d.error) {
                                  setCacheNotice(d.error);
                                } else {
                                  setCacheNotice(
                                    `Cleared ${d.removedCount ?? 0} incomplete shard(s) (reclaimed ${formatBytes(d.reclaimedBytes ?? 0)}).`
                                  );
                                  fetchImageCache();
                                }
                              }
                            )
                            .catch(() => setCacheNotice('Failed to clear incomplete shards.'))
                            .finally(() => setClearingIncomplete(false));
                        }}
                      >
                        <Trash2 size={13} />
                        <span>
                          {clearingIncomplete ? 'Clearing…' : 'Clear Incomplete Shards'}
                        </span>
                      </button>

                      {imageCache?.logPath && (
                        <button
                          type="button"
                          className="training-btn secondary"
                          onClick={() => {
                            void navigator.clipboard
                              .writeText(imageCache.logPath)
                              .then(() => {
                                setCopiedLogPath(true);
                                window.setTimeout(() => setCopiedLogPath(false), 1800);
                              })
                              .catch(() => {});
                          }}
                        >
                          {copiedLogPath ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedLogPath ? 'Copied Log Path' : 'Copy Log Path'}</span>
                        </button>
                      )}
                    </div>

                    {cacheNotice && (
                      <div className="settings-helper" style={{ marginTop: 6 }}>
                        {cacheNotice}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="tools-settings-card">
                  <div className="settings-field-header">
                    <span className="settings-label">
                      <ShieldCheck size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                      Gemini Nano Banana 3 (Optional BYOK)
                    </span>
                    {settings.geminiKeyConfigured && (
                      <span className="tools-count-badge">Key saved</span>
                    )}
                  </div>
                  <div className="settings-helper">
                    Disabled by default. Paid tier required in Google AI Studio (zero free tier).
                    Prompts and reference images are sent to Google only when this provider is
                    explicitly active.
                  </div>

                  <label className="mcp-field-label">
                    <span>
                      Gemini API Key{' '}
                      {settings.geminiKeyConfigured
                        ? '(stored securely on backend — enter new key to replace)'
                        : ''}
                    </span>
                    <div className="tools-inline-controls">
                      <input
                        type="password"
                        className="tools-text-input"
                        value={geminiKeyDraft}
                        onChange={(e) => setGeminiKeyDraft(e.target.value)}
                        placeholder={
                          settings.geminiKeyConfigured
                            ? '••••••••••••••••••••'
                            : 'Paste AIza... key'
                        }
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        className="training-btn secondary"
                        disabled={!geminiKeyDraft.trim()}
                        onClick={() => {
                          onUpdateSettings({ geminiApiKey: geminiKeyDraft.trim() });
                          setGeminiKeyDraft('');
                          setGeminiKeyMsg('API key saved locally to kora.db.');
                        }}
                      >
                        Save
                      </button>
                      {settings.geminiKeyConfigured && (
                        <button
                          type="button"
                          className="training-btn secondary"
                          onClick={() => {
                            onUpdateSettings({ clearGeminiApiKey: true });
                            setGeminiKeyMsg('API key cleared.');
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </label>
                  {geminiKeyMsg && <div className="settings-helper">{geminiKeyMsg}</div>}

                  <label className="mcp-field-label">
                    <span>Output Resolution (gemini-nano-banana-3)</span>
                    <select
                      className="tools-text-input"
                      value={settings.geminiImageSize}
                      onChange={(e) =>
                        onUpdateSettings({
                          geminiImageSize: e.target.value as GeminiImageSize,
                        })
                      }
                    >
                      <option value="1K">1K (~1024px)</option>
                      <option value="2K">2K (~2048px)</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
          )}

          {activeTab === 'data' && (
            <>
              <div className="training-section">
                <div className="settings-field-header">
                  <span className="settings-label">LoRA Training Dataset</span>
                  <span className="training-counter">
                    {count} / {TARGET_EXAMPLES} examples collected
                  </span>
                </div>

                <div className="training-progress-track" aria-hidden="true">
                  <div
                    className="training-progress-fill"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>

                <div className="training-actions-row">
                  <button
                    type="button"
                    className="training-btn secondary"
                    onClick={() => setManageOpen((prev) => !prev)}
                    aria-expanded={manageOpen}
                  >
                    <span>Manage Saved ({count})</span>
                    {manageOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  <div className="training-download-group">
                    <a
                      href="/api/training/download"
                      download="training_data.jsonl"
                      className={`training-btn ${count === 0 ? 'disabled' : ''}`}
                      aria-disabled={count === 0}
                      onClick={(e) => {
                        if (count === 0) e.preventDefault();
                      }}
                    >
                      <Download size={14} />
                      <span>
                        Download <code>training_data.jsonl</code>
                      </span>
                    </a>
                    <a
                      href="/api/training/export"
                      download="kora-lora-split.zip"
                      className={`training-btn ${count === 0 ? 'disabled' : ''}`}
                      aria-disabled={count === 0}
                      onClick={(e) => {
                        if (count === 0) e.preventDefault();
                      }}
                    >
                      <FolderArchive size={14} />
                      <span>
                        Export <code>train</code> / <code>valid</code> Split
                      </span>
                    </a>
                  </div>
                </div>

                {manageOpen && (
                  <div className="training-saved-list" role="list">
                    {orderedExamples.length === 0 ? (
                      <div className="training-saved-empty">
                        No saved examples yet. Click the thumbs-up icon under any Kora reply to save it.
                      </div>
                    ) : (
                      orderedExamples.map((item) => (
                        <div
                          key={item.messageId}
                          role="listitem"
                          className="training-saved-item"
                        >
                          <div className="training-saved-meta">
                            <span className="training-saved-prompt">
                              {getPromptSnippet(item)}
                            </span>
                            <span className="training-saved-model">{item.model}</span>
                          </div>
                          <button
                            type="button"
                            className="recent-action-btn delete"
                            onClick={() => onRemoveTrainingExample(item.messageId)}
                            title="Remove saved example"
                            aria-label="Remove saved example"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="settings-divider" />

              <div className="training-section">
                <div className="settings-field-header">
                  <span className="settings-label">Data &amp; Backups</span>
                  <span className="training-counter">
                    <Database size={12} style={{ verticalAlign: '-1px', marginRight: 5 }} />
                    kora.db{dbSizeBytes !== null ? ` · ${formatBytes(dbSizeBytes)}` : ''}
                  </span>
                </div>

                <div className="training-download-group">
                  <a
                    href="/api/backup/download"
                    download="kora-backup.db"
                    className="training-btn"
                  >
                    <Download size={14} />
                    <span>Download SQLite Backup (.db)</span>
                  </a>
                  <a
                    href="/api/backup/export-json"
                    download="kora-export.json"
                    className="training-btn"
                  >
                    <Download size={14} />
                    <span>Export Chats (JSON)</span>
                  </a>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="visually-hidden-input"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const text = await file.text();
                        const parsed = JSON.parse(text);
                        const res = await onImportJsonBackup(parsed);
                        setImportStatus(
                          `Imported ${res.importedChats} chat(s) and ${res.importedMemories} memory item(s).`
                        );
                      } catch (err) {
                        setImportStatus(
                          err instanceof Error ? err.message : 'Failed to import JSON backup.'
                        );
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="training-btn secondary"
                    onClick={() => importInputRef.current?.click()}
                  >
                    <Upload size={14} />
                    <span>Import JSON</span>
                  </button>
                </div>

                <div className="settings-divider" style={{ margin: '12px 0' }} />

                <div className="settings-field-header">
                  <span className="settings-label">Full Portable Backup (.zip)</span>
                </div>
                <label className="wizard-optin-row" style={{ marginBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={includeSecretsInBackup}
                    onChange={(e) => setIncludeSecretsInBackup(e.target.checked)}
                  />
                  <span>Include API secrets (Gemini BYOK key) in backup archive</span>
                </label>
                <div className="training-download-group">
                  <button
                    type="button"
                    className="training-btn"
                    disabled={exportingZip}
                    onClick={() => {
                      setExportingZip(true);
                      setImportStatus(null);
                      void fetch('/api/system/backup/export', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ includeSecrets: includeSecretsInBackup }),
                      })
                        .then(async (res) => {
                          if (!res.ok) {
                            const err = (await res.json().catch(() => ({}))) as { error?: string };
                            throw new Error(err.error || 'Backup export failed.');
                          }
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          const today = new Date().toISOString().slice(0, 10);
                          a.href = url;
                          a.download = `kora-backup-${today}.zip`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                          setImportStatus(`Exported kora-backup-${today}.zip.`);
                        })
                        .catch((err) => {
                          setImportStatus(
                            err instanceof Error ? err.message : 'Backup export failed.'
                          );
                        })
                        .finally(() => setExportingZip(false));
                    }}
                  >
                    <FolderArchive size={14} />
                    <span>{exportingZip ? 'Exporting…' : 'Export Full Backup (.zip)'}</span>
                  </button>

                  <input
                    ref={restoreZipInputRef}
                    type="file"
                    accept=".zip,application/zip"
                    className="visually-hidden-input"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (
                        !window.confirm(
                          'Restore this backup? Your current data directory will be saved as a .bak snapshot first.'
                        )
                      ) {
                        return;
                      }
                      setRestoringZip(true);
                      setImportStatus(null);
                      try {
                        const buf = await file.arrayBuffer();
                        const res = await fetch('/api/system/backup/import', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/zip' },
                          body: buf,
                        });
                        const data = (await res.json().catch(() => ({}))) as {
                          message?: string;
                          error?: string;
                        };
                        if (!res.ok) {
                          throw new Error(data.error || 'Restore failed.');
                        }
                        setImportStatus(
                          data.message || 'Backup restored. Please relaunch Kora.'
                        );
                      } catch (err) {
                        setImportStatus(
                          err instanceof Error ? err.message : 'Restore failed.'
                        );
                      } finally {
                        setRestoringZip(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="training-btn secondary"
                    disabled={restoringZip}
                    onClick={() => restoreZipInputRef.current?.click()}
                  >
                    <Upload size={14} />
                    <span>{restoringZip ? 'Restoring…' : 'Restore Backup (.zip)'}</span>
                  </button>
                </div>

                {importStatus && (
                  <div className="settings-helper">{importStatus}</div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
