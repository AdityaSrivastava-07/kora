import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type CSSProperties } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Calculator,
  Calendar,
  Check,
  Eye,
  FileCode,
  FileSearch,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mic,
  Plug,
  Plus,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ChatAttachment,
  GeneratedImageRecord,
  ImageAspectRatio,
  ImageQualityPreset,
  ImageStudioStatus,
  KoraSettings,
  McpServerView,
  OllamaModel,
  PendingImage,
  ThinkingMode,
} from '../types';
import { startWavRecorder, type ActiveMicRecorder } from '../utils/audioRecorder';
import { ACCEPTED_FILE_INPUT } from '../utils/ragClient';
import { ElectricBorder } from './ElectricBorder';

export interface VisionNotice {
  kind: 'switched' | 'prompt-switch' | 'missing';
  activeVisionModel?: string;
  visionModels: OllamaModel[];
  text: string;
}

interface PromptBarProps {
  isStreaming: boolean;
  disabled?: boolean;
  attachments: ChatAttachment[];
  pendingImages: PendingImage[];
  ragNotice: string | null;
  visionNotice: VisionNotice | null;
  onDismissNotice: () => void;
  onDismissVisionNotice: () => void;
  onSwitchModel: (modelName: string) => void;
  onAttachFiles: (files: File[]) => void;
  onRemoveAttachment: (attachment: ChatAttachment) => void;
  onRemoveImage: (imageId: string) => void;
  thinkingMode: ThinkingMode;
  supportsThinking: boolean;
  supportsTools: boolean;
  settings: KoraSettings;
  mcpServers: McpServerView[];
  onUpdateSettings: (patch: Partial<KoraSettings>) => void;
  onToggleMcpServer: (server: McpServerView) => void;
  onOpenToolsSettings: () => void;
  imageMode?: boolean;
  onToggleImageMode?: () => void;
  imageEditTarget?: GeneratedImageRecord | null;
  onClearImageEditTarget?: () => void;
  imageStatus?: ImageStudioStatus | null;
  onOpenImageSettings?: () => void;
  isImageGenerating?: boolean;
  isAudioPlaying?: boolean;
  onVoiceError?: (message: string) => void;
  onChangeThinkingMode: (mode: ThinkingMode) => void;
  onSend: (prompt: string) => void;
  onStop: () => void;
}

const IMAGE_ASPECT_RATIOS: ImageAspectRatio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const IMAGE_QUALITIES: { value: ImageQualityPreset; label: string }[] = [
  { value: 'draft', label: 'Draft' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'sharp', label: 'Sharp' },
];

function getFileIcon(filename: string) {
  const lower = filename.toLowerCase();
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.py') ||
    lower.endsWith('.html') ||
    lower.endsWith('.css') ||
    lower.endsWith('.json')
  ) {
    return <FileCode size={14} />;
  }
  return <FileText size={14} />;
}

function renderNoticeText(notice: string) {
  const parts = notice.split('`');
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <code key={idx} className="inline-code">
        {part}
      </code>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PromptBar({
  isStreaming,
  disabled = false,
  attachments,
  pendingImages,
  ragNotice,
  visionNotice,
  onDismissNotice,
  onDismissVisionNotice,
  onSwitchModel,
  onAttachFiles,
  onRemoveAttachment,
  onRemoveImage,
  thinkingMode,
  supportsThinking,
  supportsTools,
  settings,
  mcpServers,
  onUpdateSettings,
  onToggleMcpServer,
  onOpenToolsSettings,
  imageMode = false,
  onToggleImageMode,
  imageEditTarget = null,
  onClearImageEditTarget,
  imageStatus = null,
  onOpenImageSettings,
  isImageGenerating = false,
  isAudioPlaying = false,
  onVoiceError,
  onChangeThinkingMode,
  onSend,
  onStop,
}: PromptBarProps) {
  const [value, setValue] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [imageOptsOpen, setImageOptsOpen] = useState(false);
  const [micStatus, setMicStatus] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [micElapsedSec, setMicElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toolsPopoverRef = useRef<HTMLDivElement | null>(null);
  const imageOptsPopoverRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<ActiveMicRecorder | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      recorderRef.current = null;
    };
  }, []);

  const stopRecordingAndTranscribe = useCallback(async () => {
    const active = recorderRef.current;
    if (!active) return;
    recorderRef.current = null;
    setMicStatus('transcribing');
    setMicLevel(0);

    try {
      const wavBlob = await active.stop();
      const res = await fetch(
        `/api/voice/transcribe?modelPath=${encodeURIComponent(settings.voiceSttModelPath || '')}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'audio/wav' },
          body: wavBlob,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        text?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Transcription failed (HTTP ${res.status})`);
      }

      const transcript = (data.text || '').trim();
      if (!transcript) {
        onVoiceError?.('No speech detected.');
        return;
      }

      const el = textareaRef.current;
      const currentVal = valueRef.current;
      let nextPrompt = '';

      if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const before = currentVal.slice(0, start);
        const after = currentVal.slice(end);
        const padLeft = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
        const padRight = after.length > 0 && !/^\s/.test(after) ? ' ' : '';
        nextPrompt = `${before}${padLeft}${transcript}${padRight}${after}`;
      } else {
        const pad = currentVal.trim().length > 0 && !/\s$/.test(currentVal) ? ' ' : '';
        nextPrompt = `${currentVal}${pad}${transcript}`;
      }

      if (settings.voiceAutoSend && !isStreaming && !disabled) {
        setValue('');
        onSend(nextPrompt.trim());
      } else {
        setValue(nextPrompt);
        window.requestAnimationFrame(() => {
          textareaRef.current?.focus();
        });
      }
    } catch (err) {
      onVoiceError?.(
        err instanceof Error ? err.message : 'Unable to transcribe audio.'
      );
    } finally {
      setMicStatus('idle');
      setMicElapsedSec(0);
      setMicLevel(0);
    }
  }, [disabled, isStreaming, onSend, onVoiceError, settings.voiceAutoSend, settings.voiceSttModelPath]);

  const handleToggleMic = useCallback(async () => {
    if (micStatus === 'transcribing') return;
    if (micStatus === 'recording') {
      await stopRecordingAndTranscribe();
      return;
    }

    try {
      setMicElapsedSec(0);
      setMicLevel(0);
      const recorder = await startWavRecorder({
        onLevel: (level) => setMicLevel(level),
        onElapsedSec: (sec) => setMicElapsedSec(sec),
      });
      recorderRef.current = recorder;
      setMicStatus('recording');
    } catch (err) {
      setMicStatus('idle');
      onVoiceError?.(
        err instanceof Error
          ? err.message
          : 'Microphone access denied. Check System Settings → Privacy & Security → Microphone.'
      );
    }
  }, [micStatus, onVoiceError, stopRecordingAndTranscribe]);

  useEffect(() => {
    if (micStatus !== 'recording') return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void stopRecordingAndTranscribe();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [micStatus, stopRecordingAndTranscribe]);

  useEffect(() => {
    if (!toolsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        toolsPopoverRef.current &&
        !toolsPopoverRef.current.contains(e.target as Node)
      ) {
        setToolsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [toolsOpen]);

  useEffect(() => {
    if (!imageOptsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        imageOptsPopoverRef.current &&
        !imageOptsPopoverRef.current.contains(e.target as Node)
      ) {
        setImageOptsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setImageOptsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [imageOptsOpen]);

  useEffect(() => {
    if (!supportsTools && toolsOpen) {
      setToolsOpen(false);
    }
  }, [supportsTools, toolsOpen]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const isTaskRunning =
    isStreaming ||
    isImageGenerating ||
    micStatus !== 'idle' ||
    attachments.some((att) => att.status === 'indexing') ||
    isAudioPlaying;

  const canSend = imageMode
    ? value.trim().length > 0
    : (value.trim().length > 0 || pendingImages.length > 0) && !disabled;

  const submit = () => {
    if (!canSend || isStreaming) return;
    onSend(value.trim());
    setValue('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    const filesFromClipboard: File[] = [];

    if (items && items.length > 0) {
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) filesFromClipboard.push(f);
        }
      }
    } else if (e.clipboardData?.files?.length) {
      for (const f of Array.from(e.clipboardData.files)) {
        if (f.type.startsWith('image/')) {
          filesFromClipboard.push(f);
        }
      }
    }

    if (filesFromClipboard.length > 0) {
      const plainText = e.clipboardData?.getData('text/plain');
      if (!plainText) {
        e.preventDefault();
      }
      onAttachFiles(filesFromClipboard);
    }
  };

  return (
    <div className="prompt-dock">
      {ragNotice && (
        <div className="rag-notice" role="alert">
          <div className="rag-notice-content">
            <AlertCircle size={15} />
            <span>{renderNoticeText(ragNotice)}</span>
          </div>
          <button
            type="button"
            className="rag-notice-close"
            onClick={onDismissNotice}
            aria-label="Dismiss notice"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {visionNotice && (
        <div
          className={`vision-notice ${visionNotice.kind}`}
          role="status"
        >
          <div className="vision-notice-content">
            <Eye size={15} />
            <span>{renderNoticeText(visionNotice.text)}</span>
            {visionNotice.kind === 'prompt-switch' &&
              visionNotice.visionModels.map((vm) => (
                <button
                  key={vm.name}
                  type="button"
                  className="vision-switch-btn"
                  onClick={() => onSwitchModel(vm.name)}
                >
                  Switch to {vm.name}
                </button>
              ))}
          </div>
          <button
            type="button"
            className="rag-notice-close"
            onClick={onDismissVisionNotice}
            aria-label="Dismiss vision notice"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {pendingImages.length > 0 && (
        <div className="pending-images-bar" aria-label="Attached images">
          {pendingImages.map((img) => (
            <div key={img.id} className="pending-image-item">
              <img
                src={img.previewUrl}
                alt={img.filename}
                className="pending-image-thumb"
              />
              <button
                type="button"
                className="pending-image-remove"
                onClick={() => onRemoveImage(img.id)}
                title={`Remove ${img.filename}`}
                aria-label={`Remove ${img.filename}`}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {attachments.length > 0 && (
        <div className="attachment-chips" aria-label="Attached files">
          {attachments.map((att) => (
            <div
              key={att.id}
              className={`attachment-chip ${att.status}`}
              title={
                att.error
                  ? att.error
                  : att.status === 'ready'
                  ? `${att.filename} (${att.chunkCount ?? 0} chunks indexed)`
                  : `Indexing ${att.filename}…`
              }
            >
              <span className="attachment-chip-icon">
                {att.status === 'indexing' ? (
                  <Loader2 size={14} className="spin-icon" />
                ) : att.status === 'error' ? (
                  <AlertCircle size={14} />
                ) : (
                  getFileIcon(att.filename)
                )}
              </span>
              <span className="attachment-chip-name">{att.filename}</span>
              {att.status === 'ready' && (
                <span className="attachment-chip-ready" aria-label="Indexed">
                  <Check size={12} />
                </span>
              )}
              <button
                type="button"
                className="attachment-chip-remove"
                onClick={() => onRemoveAttachment(att)}
                title={`Remove ${att.filename}`}
                aria-label={`Remove ${att.filename}`}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      {imageMode && (
        <div className="image-studio-dock" aria-label="Image Studio controls">
          {imageEditTarget && (
            <div className="image-edit-target-chip">
              <img
                src={imageEditTarget.url}
                alt={imageEditTarget.prompt}
                className="image-edit-target-thumb"
              />
              <div className="image-edit-target-info">
                <span className="image-edit-target-tag">
                  <Wand2 size={11} />
                  <span>Editing</span>
                </span>
                <span className="image-edit-target-prompt">{imageEditTarget.prompt}</span>
              </div>
              {onClearImageEditTarget && (
                <button
                  type="button"
                  className="attachment-chip-remove"
                  onClick={onClearImageEditTarget}
                  title="Clear edit reference"
                  aria-label="Clear edit reference"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}

          <div className="image-studio-strip">
            <button
              type="button"
              className="image-studio-provider-pill"
              onClick={() => onOpenImageSettings?.()}
              title="Configure Image Studio model & memory settings"
            >
              <span>
                {settings.imageProvider === 'gemini-api'
                  ? 'Gemini 3 (BYOK)'
                  : `Local · ${
                      settings.imageModel === 'mflux-community/flux2-klein-4b-mflux-q4'
                        ? 'flux2-klein-4b-q4'
                        : settings.imageModel
                    }`}
              </span>
              {settings.imageProvider !== 'gemini-api' && settings.imageLowRam && (
                <span className="image-studio-ram-tag">Low-RAM</span>
              )}
              {(imageEditTarget || pendingImages.length > 0) && (
                <span className="image-studio-edit-tag">Edit</span>
              )}
            </button>

            <div className="image-studio-segmented" role="group" aria-label="Aspect ratio">
              {IMAGE_ASPECT_RATIOS.map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  className={`image-studio-seg-btn ${
                    settings.imageAspectRatio === ratio ? 'active' : ''
                  }`}
                  onClick={() => onUpdateSettings({ imageAspectRatio: ratio })}
                >
                  {ratio}
                </button>
              ))}
            </div>

            {settings.imageProvider !== 'gemini-api' && (
              <div className="image-studio-segmented" role="group" aria-label="Quality preset">
                {IMAGE_QUALITIES.map((q) => (
                  <button
                    key={q.value}
                    type="button"
                    className={`image-studio-seg-btn ${
                      settings.imageQualityPreset === q.value ? 'active' : ''
                    }`}
                    onClick={() => onUpdateSettings({ imageQualityPreset: q.value })}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              className={`image-studio-toggle-pill ${
                settings.imageEnhancePrompt ? 'active' : ''
              }`}
              onClick={() =>
                onUpdateSettings({ imageEnhancePrompt: !settings.imageEnhancePrompt })
              }
              title="Use local Ollama chat model to expand visual prompt before unloading LLM"
              aria-pressed={settings.imageEnhancePrompt}
            >
              <Sparkles size={12} />
              <span>Enhance</span>
            </button>

            <div className="image-opts-anchor" ref={imageOptsPopoverRef}>
              <button
                type="button"
                className={`image-studio-toggle-pill ${imageOptsOpen ? 'active' : ''}`}
                onClick={() => setImageOptsOpen((o) => !o)}
                title="Seed & steps"
                aria-expanded={imageOptsOpen}
              >
                <SlidersHorizontal size={12} />
              </button>

              {imageOptsOpen && (
                <div className="image-opts-popover" role="dialog" aria-label="Quick image parameters">
                  {settings.imageProvider !== 'gemini-api' && (
                    <>
                      <label className="image-opts-field">
                        <span>Steps ({settings.imageSteps})</span>
                        <input
                          type="range"
                          min={1}
                          max={24}
                          value={settings.imageSteps}
                          onChange={(e) =>
                            onUpdateSettings({ imageSteps: Number(e.target.value) })
                          }
                        />
                      </label>
                      <label className="image-opts-field">
                        <span>Seed (blank = random)</span>
                        <input
                          type="number"
                          min={0}
                          className="tools-text-input"
                          placeholder="Random"
                          value={settings.imageSeed ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            onUpdateSettings({
                              imageSeed: raw === '' ? null : Math.max(0, Math.floor(Number(raw))),
                            });
                          }}
                        />
                      </label>
                    </>
                  )}
                  {imageStatus && !imageStatus.mfluxInstalled && settings.imageProvider === 'local-mflux' && (
                    <div className="image-opts-warn">
                      mflux not detected. Install via <code>uv tool install mflux</code>.
                    </div>
                  )}
                  <button
                    type="button"
                    className="tools-popover-settings-link"
                    onClick={() => {
                      setImageOptsOpen(false);
                      onOpenImageSettings?.();
                    }}
                  >
                    <Settings size={12} />
                    <span>All Image Studio Settings</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ElectricBorder
        className="prompt-electric-wrap"
        color={imageMode || isImageGenerating ? '#a855f7' : '#7df9ff'}
        speed={1.4}
        chaos={0.6}
        spread={0.65}
        strands={3}
        thickness={1.5}
        glow={0.75}
        intensity={0.95}
        arcs={1.1}
        flicker={0.5}
        borderRadius={28}
        theme={settings.theme}
        active={isTaskRunning}
        intro={false}
      >
      <div className="prompt-pill">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_FILE_INPUT}
          className="visually-hidden-input"
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            if (files.length > 0) {
              onAttachFiles(files);
            }
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="attach-btn"
          onClick={() => fileInputRef.current?.click()}
          title="Attach images, PDFs, text, or code files"
          aria-label="Attach files"
        >
          <Plus size={19} />
        </button>

        <div className="tools-popover-anchor" ref={toolsPopoverRef}>
          {(() => {
            const calcDateOn =
              settings.toolsCalculatorEnabled || settings.toolsDatetimeEnabled;
            const notesConfigured = settings.notesFolderPath.trim().length > 0;
            const notesActive = settings.toolsNotesEnabled && notesConfigured;
            const mcpConnectedCount = mcpServers.filter(
              (s) => s.enabled && s.status === 'connected' && s.toolCount > 0
            ).length;
            const anyToolsOn =
              calcDateOn ||
              notesActive ||
              settings.toolsCalendarEnabled ||
              settings.toolsWebSearchEnabled ||
              mcpConnectedCount > 0;

            return (
              <>
                <button
                  type="button"
                  className={`tools-trigger-pill ${!supportsTools ? 'disabled' : ''} ${
                    supportsTools && anyToolsOn ? 'active' : ''
                  }`}
                  disabled={!supportsTools}
                  onClick={() => setToolsOpen((prev) => !prev)}
                  aria-expanded={toolsOpen}
                  aria-haspopup="dialog"
                  title={
                    !supportsTools
                      ? 'This model does not support tool calling.'
                      : settings.toolsWebSearchEnabled
                      ? 'Local & MCP Tools (Web Search is ON)'
                      : 'Configure local & MCP tools'
                  }
                >
                  <Wrench size={14} />
                  <span>Tools</span>
                  {supportsTools && settings.toolsWebSearchEnabled && (
                    <span
                      className="tools-web-amber-dot"
                      title="Web Search (SearXNG) is active"
                      aria-label="Web search active"
                    />
                  )}
                </button>

                {toolsOpen && supportsTools && (
                  <div
                    className="tools-popover"
                    role="dialog"
                    aria-label="Local and MCP Tools"
                  >
                    <div className="tools-popover-header">
                      <span>Tools</span>
                      <button
                        type="button"
                        className="tools-popover-settings-link"
                        onClick={() => {
                          setToolsOpen(false);
                          onOpenToolsSettings();
                        }}
                      >
                        <Settings size={12} />
                        <span>Settings</span>
                      </button>
                    </div>

                    <div className="tools-popover-list">
                      <div className="tools-popover-row">
                        <div className="tools-popover-info">
                          <span className="tools-popover-title">
                            <Calculator size={13} />
                            <span>Calculator &amp; Date/Time</span>
                          </span>
                          <span className="tools-popover-sub">
                            Offline math &amp; local clock
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={calcDateOn}
                          aria-label="Toggle Calculator & Date/Time"
                          className={`settings-switch mini ${calcDateOn ? 'on' : ''}`}
                          onClick={() => {
                            const next = !calcDateOn;
                            onUpdateSettings({
                              toolsCalculatorEnabled: next,
                              toolsDatetimeEnabled: next,
                            });
                          }}
                        >
                          <span className="settings-switch-thumb" />
                        </button>
                      </div>

                      <div className="tools-popover-row">
                        <div className="tools-popover-info">
                          <span className="tools-popover-title">
                            <FileSearch size={13} />
                            <span>Local Notes Search</span>
                          </span>
                          <span className="tools-popover-sub">
                            {notesConfigured
                              ? settings.notesFolderPath
                              : 'Set folder in Settings → Tools'}
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={notesActive}
                          aria-label="Toggle Local Notes Search"
                          className={`settings-switch mini ${notesActive ? 'on' : ''}`}
                          onClick={() => {
                            if (!notesConfigured) {
                              setToolsOpen(false);
                              onOpenToolsSettings();
                              return;
                            }
                            onUpdateSettings({
                              toolsNotesEnabled: !settings.toolsNotesEnabled,
                            });
                          }}
                        >
                          <span className="settings-switch-thumb" />
                        </button>
                      </div>

                      <div className="tools-popover-row">
                        <div className="tools-popover-info">
                          <span className="tools-popover-title">
                            <Calendar size={13} />
                            <span>Calendar &amp; Reminders</span>
                          </span>
                          <span className="tools-popover-sub">
                            Read-only Apple Events access
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.toolsCalendarEnabled}
                          aria-label="Toggle Calendar & Reminders"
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

                      {mcpServers.length > 0 && (
                        <div className="tools-popover-divider" />
                      )}

                      {mcpServers.map((srv) => (
                        <div key={srv.id} className="tools-popover-row">
                          <div className="tools-popover-info">
                            <span className="tools-popover-title">
                              <Plug size={13} />
                              <span>{srv.name}</span>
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
                                title={
                                  srv.error
                                    ? srv.error
                                    : srv.enabled
                                    ? `${srv.status} (${srv.toolCount} tools)`
                                    : 'Disabled'
                                }
                              />
                            </span>
                            <span className="tools-popover-sub">
                              {srv.enabled
                                ? `${srv.toolCount} tool${srv.toolCount === 1 ? '' : 's'}${
                                    srv.askBeforeRunning ? ' · Ask' : ''
                                  }`
                                : 'Disconnected'}
                            </span>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={srv.enabled}
                            aria-label={`Toggle MCP server ${srv.name}`}
                            className={`settings-switch mini ${srv.enabled ? 'on' : ''}`}
                            onClick={() => onToggleMcpServer(srv)}
                          >
                            <span className="settings-switch-thumb" />
                          </button>
                        </div>
                      ))}

                      <div className="tools-popover-divider" />

                      <div className="tools-popover-row">
                        <div className="tools-popover-info">
                          <span className="tools-popover-title">
                            <Globe size={13} />
                            <span>Web Search (SearXNG)</span>
                            {settings.toolsWebSearchEnabled && (
                              <span className="tools-web-badge">ONLINE</span>
                            )}
                          </span>
                          <span className="tools-popover-sub">
                            {settings.searxngUrl || 'http://localhost:8080'}
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.toolsWebSearchEnabled}
                          aria-label="Toggle Web Search (SearXNG)"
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
                    </div>
                  </div>
                )}
              </>
            );
          })()}

          {onToggleImageMode && (
            <button
              type="button"
              className={`image-mode-trigger-pill ${imageMode ? 'active' : ''}`}
              onClick={onToggleImageMode}
              aria-pressed={imageMode}
              title={
                imageMode
                  ? 'Exit Image Studio mode (back to Chat)'
                  : 'Switch to Image Studio (local mflux generation & editing)'
              }
            >
              <ImageIcon size={14} />
              <span>Image</span>
            </button>
          )}
        </div>

        <textarea
          ref={textareaRef}
          rows={1}
          className="prompt-textarea"
          placeholder={
            imageMode
              ? imageEditTarget || pendingImages.length > 0
                ? 'Describe changes for this image…'
                : 'Describe an image to generate…'
              : pendingImages.length > 0
              ? 'Ask Kora about the attached image(s)'
              : attachments.some((a) => a.status === 'ready')
              ? 'Ask Kora about your attached files'
              : 'Ask Kora'
          }
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label="Message Kora"
        />

        {!imageMode && (
          <div
            className={`think-mode-toggle ${!supportsThinking ? 'disabled' : ''}`}
            role="group"
            aria-label="Reasoning mode"
            title={
              supportsThinking
                ? 'Choose Fast or Think reasoning mode'
                : 'This model does not support thinking mode.'
            }
          >
            <button
              type="button"
              className={`think-mode-btn ${
                supportsThinking && thinkingMode === 'fast' ? 'active' : ''
              }`}
              disabled={!supportsThinking}
              onClick={() => onChangeThinkingMode('fast')}
              aria-pressed={supportsThinking && thinkingMode === 'fast'}
            >
              Fast
            </button>
            <button
              type="button"
              className={`think-mode-btn ${
                supportsThinking && thinkingMode === 'think' ? 'active' : ''
              }`}
              disabled={!supportsThinking}
              onClick={() => onChangeThinkingMode('think')}
              aria-pressed={supportsThinking && thinkingMode === 'think'}
            >
              Think
            </button>
          </div>
        )}

        <div className="mic-control-group">
          {micStatus === 'recording' && (
            <div className="mic-recording-pill" role="status" aria-live="polite">
              <span
                className="mic-level-bar"
                style={{ '--mic-level': micLevel.toFixed(3) } as CSSProperties}
              />
              <span className="mic-timer">{formatElapsed(micElapsedSec)}</span>
            </div>
          )}

          <button
            type="button"
            className={`mic-btn ${micStatus}`}
            style={
              micStatus === 'recording'
                ? ({ '--mic-level': micLevel.toFixed(3) } as CSSProperties)
                : undefined
            }
            onClick={() => {
              void handleToggleMic();
            }}
            disabled={micStatus === 'transcribing'}
            title={
              micStatus === 'recording'
                ? 'Stop recording and transcribe (Esc)'
                : micStatus === 'transcribing'
                ? 'Transcribing locally with whisper.cpp…'
                : 'Dictate message offline (whisper.cpp)'
            }
            aria-label={
              micStatus === 'recording'
                ? 'Stop recording'
                : micStatus === 'transcribing'
                ? 'Transcribing audio'
                : 'Voice dictation'
            }
          >
            {micStatus === 'transcribing' ? (
              <Loader2 size={16} className="spin-icon" />
            ) : micStatus === 'recording' ? (
              <Square size={14} fill="currentColor" />
            ) : (
              <Mic size={17} />
            )}
          </button>
        </div>

        {isStreaming ? (
          <button
            type="button"
            className="send-stop-btn"
            onClick={onStop}
            title="Stop generating"
            aria-label="Stop generating"
          >
            <Square size={15} fill="currentColor" />
          </button>
        ) : (
          <button
            type="button"
            className="send-stop-btn"
            onClick={submit}
            disabled={!canSend}
            title="Send message"
            aria-label="Send message"
          >
            <ArrowUp size={19} strokeWidth={2.25} />
          </button>
        )}
      </div>
      </ElectricBorder>
      <div className="prompt-disclaimer">
        {imageMode
          ? settings.imageProvider === 'gemini-api'
            ? 'Image Studio · Gemini Nano Banana 3 (Cloud BYOK)'
            : 'Image Studio runs 100% locally via mflux (MLX)'
          : 'Kora runs 100% locally via Ollama'}
      </div>
    </div>
  );
}
