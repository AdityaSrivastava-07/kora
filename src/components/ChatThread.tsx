import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Loader2,
  Pencil,
  RotateCcw,
  ShieldAlert,
  Square,
  ThumbsUp,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ChatImage,
  GeneratedImageRecord,
  Message,
  RagSource,
  Theme,
  ToolTraceItem,
} from '../types';
import { GeneratedImageCard, isXetDownloadError } from './GeneratedImageCard';
import { KoraLogo } from './KoraLogo';
import { MarkdownContent, type PreviewTriggerInfo } from './MarkdownContent';

interface ChatThreadProps {
  messages: Message[];
  streamingMessageId: string | null;
  savedTrainingIds: Set<string>;
  supportsThinking?: boolean;
  theme?: Theme;
  speakingMessageId?: string | null;
  loadingAudioMessageId?: string | null;
  onRegenerate: (assistantMessageId: string) => void;
  onEditAndSend: (userMessageId: string, newContent: string) => void;
  onToggleSaveTraining: (assistantMessageId: string) => void;
  onToggleSpeak?: (assistantMessageId: string, content: string) => void;
  onPreviewCode: (info: PreviewTriggerInfo) => void;
  onConfirmToolCall?: (confirmationId: string, approved: boolean) => void;
  onSwitchToThinkMode?: () => void;
  onCancelImageJob?: (jobId: string) => void;
  onEditGeneratedImage?: (image: GeneratedImageRecord) => void;
  onRegenerateImageVariation?: (image: GeneratedImageRecord) => void;
  onInspectImageWithVision?: (image: GeneratedImageRecord) => void;
  onRetryWithoutXet?: () => void;
}

function UserMessageRow({
  message,
  disabled,
  onEditAndSend,
  onOpenLightbox,
}: {
  message: Message;
  disabled: boolean;
  onEditAndSend: (userMessageId: string, newContent: string) => void;
  onOpenLightbox: (image: ChatImage) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraft(message.content);
    }
  }, [message.content, isEditing]);

  useEffect(() => {
    if (!isEditing || !textareaRef.current) return;
    const el = textareaRef.current;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [isEditing]);

  useEffect(() => {
    if (!isEditing || !textareaRef.current) return;
    const el = textareaRef.current;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [draft, isEditing]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleCancel = () => {
    setDraft(message.content);
    setIsEditing(false);
  };

  const handleSaveAndSend = () => {
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    setIsEditing(false);
    onEditAndSend(message.id, trimmed);
  };

  if (isEditing) {
    return (
      <div className="message-row-user editing">
        <div className="user-edit-card">
          <textarea
            ref={textareaRef}
            className="user-edit-textarea"
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                handleCancel();
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                handleSaveAndSend();
              }
            }}
            aria-label="Edit message"
          />
          <div className="user-edit-actions">
            <button
              type="button"
              className="user-edit-btn cancel"
              onClick={handleCancel}
            >
              Cancel
            </button>
            <button
              type="button"
              className="user-edit-btn save"
              onClick={handleSaveAndSend}
              disabled={!draft.trim() || disabled}
            >
              Save &amp; Send
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="message-row-user">
      <div className="user-bubble-group">
        <div className="user-message-actions">
          <button
            type="button"
            className="msg-action-btn"
            onClick={handleCopy}
            title={copied ? 'Copied' : 'Copy prompt'}
            aria-label="Copy prompt"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          <button
            type="button"
            className="msg-action-btn"
            onClick={() => {
              setDraft(message.content);
              setIsEditing(true);
            }}
            disabled={disabled}
            title="Edit prompt"
            aria-label="Edit prompt"
          >
            <Pencil size={14} />
          </button>
        </div>
        <div className="user-bubble">
          {message.images && message.images.length > 0 && (
            <div className="user-bubble-images">
              {message.images.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  className="user-bubble-image-btn"
                  onClick={() => onOpenLightbox(img)}
                  title={`View ${img.filename}`}
                  aria-label={`View ${img.filename}`}
                >
                  <img
                    src={img.url}
                    alt={img.filename}
                    className="user-bubble-image"
                  />
                </button>
              ))}
            </div>
          )}
          {message.content && (
            <div className="user-bubble-text">{message.content}</div>
          )}
        </div>
      </div>
    </div>
  );
}

function ThinkingAccordion({
  thinking,
  thinkingDurationSec,
  hasContent,
  isStreamingThis,
}: {
  thinking: string;
  thinkingDurationSec?: number;
  hasContent: boolean;
  isStreamingThis: boolean;
}) {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const [liveSec, setLiveSec] = useState<number>(0);
  const startedAtRef = useRef<number>(Date.now());

  const isCurrentlyThinking =
    isStreamingThis && !hasContent && thinkingDurationSec === undefined;

  useEffect(() => {
    if (!isCurrentlyThinking) return;
    startedAtRef.current = Date.now();
    setLiveSec(0);
    const id = window.setInterval(() => {
      setLiveSec((Date.now() - startedAtRef.current) / 1000);
    }, 100);
    return () => window.clearInterval(id);
  }, [isCurrentlyThinking]);

  const isExpanded =
    userExpanded !== null ? userExpanded : isCurrentlyThinking;

  const frozenDuration = thinkingDurationSec ?? liveSec;
  let headerLabel: string;
  if (isCurrentlyThinking) {
    headerLabel = `Thinking… ${liveSec.toFixed(1)}s`;
  } else if (frozenDuration >= 1) {
    headerLabel = `Thought for ${Math.round(frozenDuration)} s`;
  } else {
    headerLabel = 'Thought process';
  }

  return (
    <div className={`thinking-accordion ${isCurrentlyThinking ? 'active' : ''}`}>
      <button
        type="button"
        className="thinking-header"
        onClick={() => setUserExpanded(!isExpanded)}
        aria-expanded={isExpanded}
      >
        <span
          className={`thinking-header-label ${
            isCurrentlyThinking ? 'thinking-pulsing' : ''
          }`}
        >
          {headerLabel}
        </span>
        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {isExpanded && (
        <div className="thinking-body">
          <MarkdownContent content={thinking} />
        </div>
      )}
    </div>
  );
}

function formatDurationMs(ms?: number): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function ToolTracePill({
  trace,
  onConfirm,
}: {
  trace: ToolTraceItem;
  onConfirm?: (confirmationId: string, approved: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(trace.status === 'pending_confirm');
  const [decisionSent, setDecisionSent] = useState(false);

  useEffect(() => {
    if (trace.status === 'pending_confirm') {
      setExpanded(true);
    }
  }, [trace.status]);

  const title = trace.serverName
    ? `${trace.serverName}: ${trace.displayName || trace.toolName}`
    : trace.displayName || trace.toolName;
  const duration = formatDurationMs(trace.durationMs);

  let statusIcon;
  if (trace.status === 'running') {
    statusIcon = <Loader2 size={13} className="spin-icon" />;
  } else if (trace.status === 'pending_confirm') {
    statusIcon = <ShieldAlert size={13} />;
  } else if (trace.status === 'error' || trace.status === 'denied') {
    statusIcon = <AlertCircle size={13} />;
  } else {
    statusIcon = <Check size={13} />;
  }

  return (
    <div className={`tool-trace-item status-${trace.status}`}>
      <button
        type="button"
        className="tool-trace-pill"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <span className="tool-trace-status-icon">{statusIcon}</span>
        <Wrench size={12} className="tool-trace-wrench" />
        <span className="tool-trace-name">{title}</span>
        {trace.status === 'pending_confirm' && (
          <span className="tool-trace-badge confirm">Approval needed</span>
        )}
        {trace.status === 'denied' && (
          <span className="tool-trace-badge error">Denied</span>
        )}
        {duration && <span className="tool-trace-duration">{duration}</span>}
        {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>

      {expanded && (
        <div className="tool-trace-details">
          {trace.status === 'pending_confirm' && trace.confirmationId && onConfirm && (
            <div className="tool-confirm-bar">
              <span className="tool-confirm-text">
                Allow this MCP tool to execute?
              </span>
              <div className="tool-confirm-actions">
                <button
                  type="button"
                  className="tool-confirm-btn deny"
                  disabled={decisionSent}
                  onClick={() => {
                    setDecisionSent(true);
                    onConfirm(trace.confirmationId!, false);
                  }}
                >
                  Deny
                </button>
                <button
                  type="button"
                  className="tool-confirm-btn allow"
                  disabled={decisionSent}
                  onClick={() => {
                    setDecisionSent(true);
                    onConfirm(trace.confirmationId!, true);
                  }}
                >
                  Allow
                </button>
              </div>
            </div>
          )}

          <div className="tool-trace-section">
            <div className="tool-trace-section-label">Arguments</div>
            <pre className="tool-trace-pre">
              {JSON.stringify(trace.args ?? {}, null, 2)}
            </pre>
          </div>

          {(trace.output || trace.error) && (
            <div className="tool-trace-section">
              <div className="tool-trace-section-label">
                {trace.error ? 'Error' : 'Output'}
              </div>
              <pre className="tool-trace-pre">
                {trace.error && !trace.output ? trace.error : trace.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SourcesPill({ sources }: { sources: RagSource[] }) {
  const [expanded, setExpanded] = useState(false);

  const uniqueFilenames = Array.from(new Set(sources.map((s) => s.filename)));

  return (
    <div className="sources-block">
      <button
        type="button"
        className="sources-pill"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <FileText size={13} />
        <span>
          Sources ({uniqueFilenames.length}{' '}
          {uniqueFilenames.length === 1 ? 'file' : 'files'})
        </span>
        {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>

      {expanded && (
        <div className="sources-list">
          {sources.map((src) => (
            <div key={src.id} className="source-item">
              <div className="source-item-header">
                <span className="source-filename">{src.filename}</span>
                <span className="source-meta-right">
                  {src.matchType && (
                    <span className="source-match-badge">{src.matchType}</span>
                  )}
                  <span className="source-section">{src.section}</span>
                </span>
              </div>
              <p className="source-excerpt">
                {src.text.length > 220 ? `${src.text.slice(0, 220).trimEnd()}…` : src.text}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AssistantActions({
  content,
  isSavedForTraining,
  isSpeakingThis,
  isLoadingAudioThis,
  isError,
  onRegenerate,
  onToggleSaveTraining,
  onToggleSpeak,
  disabled,
}: {
  content: string;
  isSavedForTraining: boolean;
  isSpeakingThis: boolean;
  isLoadingAudioThis: boolean;
  isError?: boolean;
  onRegenerate: () => void;
  onToggleSaveTraining: () => void;
  onToggleSpeak?: () => void;
  disabled: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="assistant-actions">
      <button
        type="button"
        className="msg-action-btn"
        onClick={handleCopy}
        title={copied ? 'Copied' : 'Copy response'}
        aria-label="Copy response"
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
      <button
        type="button"
        className="msg-action-btn"
        onClick={onRegenerate}
        disabled={disabled}
        title="Regenerate response"
        aria-label="Regenerate response"
      >
        <RotateCcw size={15} />
      </button>
      {!isError && content.trim().length > 0 && onToggleSpeak && (
        <button
          type="button"
          className={`msg-action-btn ${
            isSpeakingThis ? 'speaking-active' : isLoadingAudioThis ? 'speaking-loading' : ''
          }`}
          onClick={onToggleSpeak}
          title={
            isSpeakingThis
              ? 'Stop reading aloud'
              : isLoadingAudioThis
              ? 'Preparing audio… (click to cancel)'
              : 'Read aloud'
          }
          aria-label={
            isSpeakingThis
              ? 'Stop reading aloud'
              : isLoadingAudioThis
              ? 'Cancel audio generation'
              : 'Read aloud'
          }
          aria-pressed={isSpeakingThis || isLoadingAudioThis}
        >
          {isLoadingAudioThis ? (
            <Loader2 size={15} className="spin-icon" />
          ) : isSpeakingThis ? (
            <Square size={13} fill="currentColor" />
          ) : (
            <Volume2 size={15} />
          )}
        </button>
      )}
      {!isError && content.trim().length > 0 && (
        <button
          type="button"
          className={`msg-action-btn ${isSavedForTraining ? 'saved-training' : ''}`}
          onClick={onToggleSaveTraining}
          disabled={disabled}
          title={
            isSavedForTraining
              ? 'Saved for training — click to remove'
              : 'Save for training'
          }
          aria-label={
            isSavedForTraining
              ? 'Saved for training — click to remove'
              : 'Save for training'
          }
          aria-pressed={isSavedForTraining}
        >
          <ThumbsUp
            size={15}
            fill={isSavedForTraining ? 'currentColor' : 'none'}
          />
        </button>
      )}
    </div>
  );
}

export function ChatThread({
  messages,
  streamingMessageId,
  savedTrainingIds,
  supportsThinking = false,
  theme = 'dark',
  speakingMessageId = null,
  loadingAudioMessageId = null,
  onRegenerate,
  onEditAndSend,
  onToggleSaveTraining,
  onToggleSpeak,
  onPreviewCode,
  onConfirmToolCall,
  onSwitchToThinkMode,
  onCancelImageJob,
  onEditGeneratedImage,
  onRegenerateImageVariation,
  onInspectImageWithVision,
  onRetryWithoutXet,
}: ChatThreadProps) {
  const isAnyStreaming = streamingMessageId !== null;
  const [lightboxImage, setLightboxImage] = useState<ChatImage | null>(null);

  useEffect(() => {
    if (!lightboxImage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [lightboxImage]);

  return (
    <div className="chat-thread">
      {messages.map((message) => {
        if (message.role === 'user') {
          return (
            <UserMessageRow
              key={message.id}
              message={message}
              disabled={isAnyStreaming}
              onEditAndSend={onEditAndSend}
              onOpenLightbox={setLightboxImage}
            />
          );
        }

        const isStreamingThis = message.id === streamingMessageId;

        return (
          <div key={message.id} className="message-row-assistant">
            <div className="assistant-avatar">
              <KoraLogo size={28} isLoading={isStreamingThis} />
            </div>
            <div className="assistant-body">
              {message.thinking && message.thinking.trim().length > 0 && (
                <ThinkingAccordion
                  thinking={message.thinking}
                  thinkingDurationSec={message.thinkingDurationSec}
                  hasContent={Boolean(message.content && message.content.length > 0)}
                  isStreamingThis={isStreamingThis}
                />
              )}

              {message.toolCalls && message.toolCalls.length > 0 && (
                <div className="tool-traces-list" aria-label="Tool invocations">
                  {message.toolCalls.map((trace) => (
                    <ToolTracePill
                      key={trace.callId}
                      trace={trace}
                      onConfirm={onConfirmToolCall}
                    />
                  ))}
                </div>
              )}

              {message.toolWarning && (
                <div className="tool-warning-banner" role="status">
                  <span>{message.toolWarning}</span>
                  {supportsThinking && onSwitchToThinkMode && (
                    <button
                      type="button"
                      className="tool-warning-action"
                      onClick={onSwitchToThinkMode}
                    >
                      Switch to Think mode
                    </button>
                  )}
                </div>
              )}

              {(message.generatedImage || message.imageProgress) ? (
                <GeneratedImageCard
                  generatedImage={message.generatedImage}
                  progress={message.imageProgress}
                  theme={theme}
                  onCancelJob={onCancelImageJob}
                  onEditImage={(img) => onEditGeneratedImage?.(img)}
                  onRegenerateVariation={(img) => onRegenerateImageVariation?.(img)}
                  onInspectWithVision={(img) => onInspectImageWithVision?.(img)}
                />
              ) : message.isError ? (
                <div className="assistant-error">
                  <div>{message.content}</div>
                  {isXetDownloadError(message.content) && onRetryWithoutXet && (
                    <button
                      type="button"
                      className="tool-warning-action"
                      style={{ marginTop: 8 }}
                      onClick={onRetryWithoutXet}
                    >
                      Disable HF Xet for stable downloads
                    </button>
                  )}
                </div>
              ) : message.content ? (
                <MarkdownContent
                  content={message.content}
                  messageId={message.id}
                  onPreviewCode={onPreviewCode}
                />
              ) : isStreamingThis &&
                !message.thinking &&
                (!message.toolCalls || message.toolCalls.length === 0) ? (
                <div className="markdown-body" style={{ color: 'var(--text-muted)' }}>
                  Thinking…
                </div>
              ) : null}

              {!isStreamingThis && message.sources && message.sources.length > 0 && (
                <SourcesPill sources={message.sources} />
              )}

              {!isStreamingThis &&
                !message.generatedImage &&
                !message.imageProgress &&
                (message.content || message.isError) && (
                <AssistantActions
                  content={message.content}
                  isSavedForTraining={savedTrainingIds.has(message.id)}
                  isSpeakingThis={speakingMessageId === message.id}
                  isLoadingAudioThis={loadingAudioMessageId === message.id}
                  isError={message.isError}
                  onRegenerate={() => onRegenerate(message.id)}
                  onToggleSaveTraining={() => onToggleSaveTraining(message.id)}
                  onToggleSpeak={
                    onToggleSpeak
                      ? () => onToggleSpeak(message.id, message.content)
                      : undefined
                  }
                  disabled={isAnyStreaming}
                />
              )}
            </div>
          </div>
        );
      })}

      {lightboxImage && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.filename}
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="lightbox-content"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setLightboxImage(null)}
              aria-label="Close image preview"
              title="Close"
            >
              <X size={20} />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.filename}
              className="lightbox-img"
            />
            <div className="lightbox-caption">{lightboxImage.filename}</div>
          </div>
        </div>
      )}
    </div>
  );
}
