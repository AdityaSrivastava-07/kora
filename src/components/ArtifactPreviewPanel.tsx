import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Monitor,
  Pencil,
  RotateCcw,
  RotateCw,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import {
  buildSandboxedSrcdoc,
  hasExternalUrls,
  type ResolvedArtifact,
  type SvgBackdrop,
} from '../utils/artifactPreview';

interface ConsoleLogEntry {
  id: string;
  level: 'log' | 'warn' | 'error';
  text: string;
}

interface ArtifactPreviewPanelProps {
  artifact: ResolvedArtifact;
  widthPx: number | null;
  isResizing: boolean;
  onClose: () => void;
}

export function ArtifactPreviewPanel({
  artifact,
  widthPx,
  isResizing,
  onClose,
}: ArtifactPreviewPanelProps) {
  const artifactIdentity = `${artifact.messageId}:${artifact.blockIndex}`;
  const [viewMode, setViewMode] = useState<'preview' | 'code'>(
    artifact.isClosed ? 'preview' : 'code'
  );
  const [isEditing, setIsEditing] = useState(false);
  const [editedCode, setEditedCode] = useState<string | null>(null);
  const [debouncedCode, setDebouncedCode] = useState<string>(artifact.rawCode);
  const [viewportMode, setViewportMode] = useState<'desktop' | 'mobile'>('desktop');
  const [svgBackdrop, setSvgBackdrop] = useState<SvgBackdrop>('checkerboard');
  const [iframeKey, setIframeKey] = useState(0);
  const [copied, setCopied] = useState(false);
  const [externalNoticeDismissed, setExternalNoticeDismissed] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogEntry[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const userChoseViewRef = useRef(false);
  const prevClosedRef = useRef(artifact.isClosed);
  const prevIdentityRef = useRef(artifactIdentity);

  // Reset state when switching to a different code block
  useEffect(() => {
    if (prevIdentityRef.current !== artifactIdentity) {
      prevIdentityRef.current = artifactIdentity;
      userChoseViewRef.current = false;
      prevClosedRef.current = artifact.isClosed;
      setViewMode(artifact.isClosed ? 'preview' : 'code');
      setIsEditing(false);
      setEditedCode(null);
      setDebouncedCode(artifact.rawCode);
      setExternalNoticeDismissed(false);
      setConsoleLogs([]);
      setIframeKey((k) => k + 1);
    }
  }, [artifactIdentity, artifact.isClosed, artifact.rawCode]);

  // Auto-switch from Code -> Live Preview once streaming fence closes
  useEffect(() => {
    const wasClosed = prevClosedRef.current;
    prevClosedRef.current = artifact.isClosed;
    if (!wasClosed && artifact.isClosed && !userChoseViewRef.current) {
      setViewMode('preview');
    }
  }, [artifact.isClosed]);

  // Debounce live edits (~300ms) into iframe preview without touching SQLite
  const activeCode = editedCode !== null ? editedCode : artifact.rawCode;
  useEffect(() => {
    if (editedCode === null) {
      setDebouncedCode(artifact.rawCode);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedCode(editedCode);
      setConsoleLogs([]);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [editedCode, artifact.rawCode]);

  // Listen to sandboxed console messages only from this exact iframe instance
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as {
        type?: string;
        level?: string;
        text?: string;
      } | null;
      if (!data || data.type !== 'kora-preview-console') return;
      const level =
        data.level === 'warn' || data.level === 'error' ? data.level : 'log';
      const text = typeof data.text === 'string' ? data.text : String(data.text ?? '');

      setConsoleLogs((prev) => [
        ...prev.slice(-99),
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          level,
          text,
        },
      ]);
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const externalBlockedDetected = useMemo(
    () =>
      hasExternalUrls(activeCode) ||
      hasExternalUrls(artifact.bundledCss) ||
      hasExternalUrls(artifact.bundledJs),
    [activeCode, artifact.bundledCss, artifact.bundledJs]
  );

  const wrappedHtml = useMemo(
    () =>
      buildSandboxedSrcdoc({
        language: artifact.language,
        code: debouncedCode,
        bundledCss: artifact.bundledCss,
        bundledJs: artifact.bundledJs,
        svgBackdrop,
      }),
    [artifact.language, artifact.bundledCss, artifact.bundledJs, debouncedCode, svgBackdrop]
  );

  const errorCount = useMemo(
    () => consoleLogs.filter((l) => l.level === 'error').length,
    [consoleLogs]
  );

  const lineNumbers = useMemo(() => {
    const count = activeCode.split('\n').length;
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [activeCode]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeCode], { type: artifact.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = artifact.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleRefresh = () => {
    setConsoleLogs([]);
    setIframeKey((k) => k + 1);
  };

  const highlightedMarkdown = useMemo(() => {
    const lang = artifact.rawLanguage || artifact.language;
    return `\`\`\`${lang}\n${activeCode}\n\`\`\``;
  }, [activeCode, artifact.language, artifact.rawLanguage]);

  return (
    <aside
      className="artifact-panel"
      style={widthPx !== null ? { width: `${widthPx}px` } : undefined}
      aria-label="Live Artifact Preview"
    >
      <div className="artifact-header">
        <div className="artifact-header-left">
          <span className="artifact-title" title={artifact.title}>
            {artifact.title}
          </span>
          {!artifact.isClosed && (
            <span className="artifact-streaming-badge">Streaming…</span>
          )}
          {artifact.bundledLabel && (
            <span className="artifact-bundled-badge">{artifact.bundledLabel}</span>
          )}
        </div>

        <div className="artifact-header-controls">
          <div className="artifact-view-toggle" role="tablist" aria-label="Artifact view mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'preview'}
              className={`artifact-view-btn ${viewMode === 'preview' ? 'active' : ''}`}
              onClick={() => {
                userChoseViewRef.current = true;
                setViewMode('preview');
              }}
            >
              Live Preview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'code'}
              className={`artifact-view-btn ${viewMode === 'code' ? 'active' : ''}`}
              onClick={() => {
                userChoseViewRef.current = true;
                setViewMode('code');
              }}
            >
              Code
            </button>
          </div>

          <div className="artifact-icon-actions">
            {viewMode === 'preview' && artifact.language === 'svg' && (
              <div className="svg-backdrop-group" role="group" aria-label="SVG backdrop">
                {(['light', 'dark', 'checkerboard'] as SvgBackdrop[]).map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    className={`svg-backdrop-btn ${bg} ${
                      svgBackdrop === bg ? 'active' : ''
                    }`}
                    onClick={() => setSvgBackdrop(bg)}
                    title={`${bg.charAt(0).toUpperCase() + bg.slice(1)} backdrop`}
                    aria-label={`${bg} backdrop`}
                    aria-pressed={svgBackdrop === bg}
                  />
                ))}
              </div>
            )}

            {viewMode === 'preview' && (
              <>
                <button
                  type="button"
                  className="artifact-icon-btn"
                  onClick={() =>
                    setViewportMode((m) => (m === 'desktop' ? 'mobile' : 'desktop'))
                  }
                  title={
                    viewportMode === 'desktop'
                      ? 'Switch to Mobile (390px) frame'
                      : 'Switch to Desktop (100%) frame'
                  }
                  aria-label="Toggle viewport width"
                >
                  {viewportMode === 'desktop' ? (
                    <Monitor size={15} />
                  ) : (
                    <Smartphone size={15} />
                  )}
                </button>
                <button
                  type="button"
                  className="artifact-icon-btn"
                  onClick={handleRefresh}
                  title="Refresh / Re-run preview"
                  aria-label="Refresh preview"
                >
                  <RotateCw size={15} />
                </button>
              </>
            )}

            {viewMode === 'code' && (
              <>
                <button
                  type="button"
                  className={`artifact-icon-btn ${isEditing ? 'active' : ''}`}
                  onClick={() => setIsEditing((e) => !e)}
                  title={isEditing ? 'Switch to highlighted view' : 'Edit code'}
                  aria-label="Toggle code editor"
                  aria-pressed={isEditing}
                >
                  <Pencil size={14} />
                </button>
                {editedCode !== null && (
                  <button
                    type="button"
                    className="artifact-icon-btn"
                    onClick={() => {
                      setEditedCode(null);
                      setDebouncedCode(artifact.rawCode);
                      setConsoleLogs([]);
                    }}
                    title="Reset to original code"
                    aria-label="Reset code"
                  >
                    <RotateCcw size={14} />
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              className="artifact-icon-btn"
              onClick={handleCopy}
              title={copied ? 'Copied' : 'Copy code'}
              aria-label="Copy artifact code"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
            </button>
            <button
              type="button"
              className="artifact-icon-btn"
              onClick={handleDownload}
              title={`Download ${artifact.filename}`}
              aria-label={`Download ${artifact.filename}`}
            >
              <Download size={15} />
            </button>
            <button
              type="button"
              className="artifact-icon-btn"
              onClick={onClose}
              title="Close preview"
              aria-label="Close preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      </div>

      {externalBlockedDetected && !externalNoticeDismissed && (
        <div className="artifact-amber-notice" role="status">
          <div className="artifact-amber-content">
            <AlertTriangle size={14} />
            <span>External URLs are blocked in offline preview mode.</span>
          </div>
          <button
            type="button"
            className="rag-notice-close"
            onClick={() => setExternalNoticeDismissed(true)}
            aria-label="Dismiss notice"
          >
            <X size={13} />
          </button>
        </div>
      )}

      <div className="artifact-stage">
        {viewMode === 'preview' ? (
          <div
            className={`artifact-iframe-wrap ${
              viewportMode === 'mobile' ? 'mobile' : 'desktop'
            }`}
          >
            {!artifact.isClosed ? (
              <div className="artifact-streaming-placeholder">
                <span className="artifact-streaming-badge">Streaming…</span>
                <p>Waiting for code block to finish before executing preview.</p>
              </div>
            ) : (
              <iframe
                ref={iframeRef}
                key={iframeKey}
                title={artifact.title}
                srcDoc={wrappedHtml}
                sandbox="allow-scripts allow-forms"
                className={`artifact-iframe ${isResizing ? 'resizing' : ''}`}
              />
            )}
          </div>
        ) : (
          <div className="artifact-code-scroll">
            <div className="artifact-line-gutter" aria-hidden="true">
              {lineNumbers.map((num) => (
                <div key={num} className="artifact-line-num">
                  {num}
                </div>
              ))}
            </div>
            {isEditing ? (
              <textarea
                className="artifact-code-editor"
                value={activeCode}
                onChange={(e) => setEditedCode(e.target.value)}
                spellCheck={false}
                aria-label="Edit artifact code"
              />
            ) : (
              <div className="artifact-code-highlighted">
                <ReactMarkdown
                  rehypePlugins={[rehypeHighlight]}
                  components={{
                    pre({ children }) {
                      return <pre className="artifact-hl-pre">{children}</pre>;
                    },
                  }}
                >
                  {highlightedMarkdown}
                </ReactMarkdown>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="artifact-console-footer">
        <button
          type="button"
          className="artifact-console-toggle"
          onClick={() => setConsoleOpen((o) => !o)}
          aria-expanded={consoleOpen}
        >
          <span className="artifact-console-title">
            <Terminal size={13} />
            <span>Console</span>
            {consoleLogs.length > 0 && (
              <span className="artifact-console-count">{consoleLogs.length}</span>
            )}
            {errorCount > 0 && (
              <span className="artifact-console-err-badge">
                {errorCount} {errorCount === 1 ? 'error' : 'errors'}
              </span>
            )}
          </span>
          {consoleOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>

        {consoleOpen && (
          <div className="artifact-console-drawer" role="log">
            {consoleLogs.length === 0 ? (
              <div className="artifact-console-empty">No console output yet.</div>
            ) : (
              consoleLogs.map((entry) => (
                <div
                  key={entry.id}
                  className={`artifact-console-row level-${entry.level}`}
                >
                  <span className="artifact-console-level">
                    {entry.level.toUpperCase()}
                  </span>
                  <span className="artifact-console-msg">{entry.text}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
