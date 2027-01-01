import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Mic,
  RefreshCw,
  Square,
  X,
} from 'lucide-react';
import type { KoraSettings, SystemDependenciesResponse } from '../types';

interface SetupWizardProps {
  open: boolean;
  settings: KoraSettings;
  onUpdateSettings: (patch: Partial<KoraSettings>) => void;
  onRefreshModels?: () => void;
  onClose: (dismissed: boolean) => void;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return 'Unknown';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}

export function SetupWizard({
  open,
  settings,
  onUpdateSettings,
  onRefreshModels,
  onClose,
}: SetupWizardProps) {
  const [deps, setDeps] = useState<SystemDependenciesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [pullStatus, setPullStatus] = useState<string>('');
  const [pullPercent, setPullPercent] = useState<number>(0);
  const [pullError, setPullError] = useState<string | null>(null);
  const [pullBytes, setPullBytes] = useState<{ completed?: number; total?: number }>({});
  const abortRef = useRef<AbortController | null>(null);
  const autoEnabledEncodersRef = useRef(false);

  const checkDeps = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/system/dependencies');
      if (!res.ok) return;
      const data = (await res.json()) as SystemDependenciesResponse;
      setDeps(data);
      if (
        !autoEnabledEncodersRef.current &&
        data.mflux.recommendSmallEncoders &&
        (!settings.imageSmallTextEncoder || !settings.imageSmallDecoder)
      ) {
        autoEnabledEncodersRef.current = true;
        onUpdateSettings({
          imageSmallTextEncoder: true,
          imageSmallDecoder: true,
        });
      }
    } catch {
      // Ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [onUpdateSettings, settings.imageSmallDecoder, settings.imageSmallTextEncoder]);

  useEffect(() => {
    if (open) {
      void checkDeps();
    }
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [open, checkDeps]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const copyCommand = async (key: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePullModel = async (modelName: string) => {
    if (pulling) return;
    setPulling(true);
    setPullError(null);
    setPullStatus(`Starting download of ${modelName}…`);
    setPullPercent(0);
    setPullBytes({});

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch('/api/system/pull-ollama', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelName }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errJson = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Pull failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const line = frame.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          try {
            const evt = JSON.parse(line.slice(6).trim()) as {
              status?: string;
              completed?: number;
              total?: number;
              percent?: number;
              error?: string;
            };
            if (evt.status === 'error') {
              throw new Error(evt.error || 'Model pull failed.');
            }
            if (evt.status === 'cancelled') {
              setPullStatus('Download cancelled.');
              return;
            }
            if (evt.status) setPullStatus(evt.status);
            if (typeof evt.percent === 'number') setPullPercent(evt.percent);
            if (evt.completed !== undefined || evt.total !== undefined) {
              setPullBytes({ completed: evt.completed, total: evt.total });
            }
            if (evt.status === 'success') {
              setPullPercent(100);
              setPullStatus(`${modelName} is ready.`);
              onRefreshModels?.();
              void checkDeps();
            }
          } catch (innerErr) {
            if (innerErr instanceof Error && innerErr.message !== 'Unexpected token') {
              throw innerErr;
            }
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        setPullStatus('Download cancelled.');
      } else {
        setPullError(err instanceof Error ? err.message : 'Unable to pull model.');
      }
    } finally {
      setPulling(false);
      abortRef.current = null;
    }
  };

  const handleCancelPull = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  };

  const recommendedModel = deps?.ollama.recommendedModel || 'gemma4:e4b';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-wizard-title"
      onClick={() => onClose(true)}
    >
      <div
        className="settings-modal setup-wizard-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-modal-header">
          <div>
            <h2 id="setup-wizard-title" className="settings-modal-title">
              Setup Kora
            </h2>
            <p className="settings-helper" style={{ marginTop: 2 }}>
              100% local environment checklist — everything stays on your Mac.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="training-btn secondary"
              onClick={() => void checkDeps()}
              disabled={loading}
              style={{ padding: '5px 10px', fontSize: 12 }}
            >
              <RefreshCw size={13} className={loading ? 'spin-icon' : undefined} />
              <span>Re-check</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => onClose(true)}
              aria-label="Close setup wizard"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="settings-modal-body setup-wizard-body">
          {/* Step 1: Environment & Disk Space */}
          <div className="wizard-step-card">
            <div className="wizard-step-header">
              <div className="wizard-step-title">
                <span className="wizard-step-num">1</span>
                <Cpu size={15} />
                <span>Environment &amp; Disk Space</span>
              </div>
              {deps?.hardware.lowDiskSpace ? (
                <span className="wizard-badge warn">
                  <AlertTriangle size={12} /> Low space
                </span>
              ) : (
                <span className="wizard-badge ok">
                  <CheckCircle2 size={12} /> Ready
                </span>
              )}
            </div>
            <div className="wizard-metrics-row">
              <span>
                <strong>{deps?.hardware.totalRamGb ?? '—'} GB</strong>{' '}
                {deps?.hardware.isAppleSilicon ? 'Apple Silicon Unified Memory' : 'RAM'}
              </span>
              <span>·</span>
              <span>
                <HardDrive size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                <strong>{formatBytes(deps?.hardware.homeFreeBytes ?? null)}</strong> free on home
              </span>
            </div>
            {deps?.hardware.lowDiskSpace && (
              <div className="wizard-note warn">
                Less than 15 GB free disk space detected. Free up space before downloading large chat or image models.
              </div>
            )}
          </div>

          {/* Step 2: Ollama */}
          <div className="wizard-step-card">
            <div className="wizard-step-header">
              <div className="wizard-step-title">
                <span className="wizard-step-num">2</span>
                <span>Local Chat (Ollama)</span>
              </div>
              <span
                className={`wizard-badge ${
                  deps?.ollama.reachable && deps?.ollama.hasRecommendedModel
                    ? 'ok'
                    : deps?.ollama.reachable
                    ? 'neutral'
                    : 'warn'
                }`}
              >
                <span
                  className={`wizard-dot ${
                    deps?.ollama.reachable ? 'on' : 'off'
                  }`}
                />
                {deps?.ollama.reachable
                  ? deps.ollama.hasRecommendedModel
                    ? 'Model ready'
                    : 'Daemon running'
                  : deps?.ollama.installed
                  ? 'Daemon stopped'
                  : 'Not installed'}
              </span>
            </div>
            <div className="settings-helper">
              {deps?.ollama.installed
                ? `Detected ${deps.ollama.binaryPath}${deps.ollama.version ? ` (v${deps.ollama.version})` : ''} · ${deps.ollama.installedModels.length} model(s) installed.`
                : 'Install Ollama to run local chat models privately.'}
            </div>

            {!deps?.ollama.installed ? (
              <div className="wizard-cmd-row">
                <code>brew install ollama &amp;&amp; ollama serve</code>
                <button
                  type="button"
                  className="wizard-copy-btn"
                  onClick={() => void copyCommand('ollama', 'brew install ollama && ollama serve')}
                >
                  {copiedKey === 'ollama' ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
            ) : !deps?.ollama.reachable ? (
              <div className="wizard-cmd-row">
                <code>ollama serve</code>
                <button
                  type="button"
                  className="wizard-copy-btn"
                  onClick={() => void copyCommand('ollama-serve', 'ollama serve')}
                >
                  {copiedKey === 'ollama-serve' ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
            ) : !deps?.ollama.hasRecommendedModel || pulling ? (
              <div className="wizard-pull-block">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {!pulling ? (
                    <button
                      type="button"
                      className="training-btn"
                      onClick={() => void handlePullModel(recommendedModel)}
                    >
                      <Download size={13} />
                      <span>Pull {recommendedModel}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="training-btn secondary"
                      onClick={handleCancelPull}
                    >
                      <Square size={12} fill="currentColor" />
                      <span>Cancel</span>
                    </button>
                  )}
                  {pulling && (
                    <span className="settings-helper" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Loader2 size={13} className="spin-icon" />
                      {pullStatus}
                      {pullPercent > 0 ? ` (${pullPercent}%)` : ''}
                    </span>
                  )}
                </div>
                {pulling && (
                  <div className="gen-image-progress-track" style={{ marginTop: 8 }}>
                    <div
                      className="gen-image-progress-fill"
                      style={{ width: `${Math.max(4, Math.min(100, pullPercent))}%` }}
                    />
                  </div>
                )}
                {pulling && pullBytes.total ? (
                  <div className="settings-helper" style={{ marginTop: 4 }}>
                    {formatBytes(pullBytes.completed ?? 0)} / {formatBytes(pullBytes.total)}
                  </div>
                ) : null}
                {pullError && <div className="wizard-note warn">{pullError}</div>}
              </div>
            ) : null}
          </div>

          {/* Step 3: whisper.cpp */}
          <div className="wizard-step-card">
            <div className="wizard-step-header">
              <div className="wizard-step-title">
                <span className="wizard-step-num">3</span>
                <Mic size={14} />
                <span>Offline Voice (whisper.cpp)</span>
                <span className="wizard-optional-pill">Optional</span>
              </div>
              <span className={`wizard-badge ${deps?.whisper.installed ? 'ok' : 'neutral'}`}>
                <span className={`wizard-dot ${deps?.whisper.installed ? 'on' : 'off'}`} />
                {deps?.whisper.installed
                  ? deps.whisper.modelFound
                    ? 'Ready'
                    : 'CLI found'
                  : 'Not installed'}
              </span>
            </div>
            {deps?.whisper.installed ? (
              <div className="settings-helper">
                CLI: {deps.whisper.binaryPath}
                {deps.whisper.modelFound
                  ? ` · Model found.`
                  : ' · Download a ggml model to ~/.kora/models/ for dictation.'}
              </div>
            ) : (
              <div className="wizard-cmd-row">
                <code>brew install whisper-cpp</code>
                <button
                  type="button"
                  className="wizard-copy-btn"
                  onClick={() => void copyCommand('whisper', 'brew install whisper-cpp')}
                >
                  {copiedKey === 'whisper' ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
            )}
          </div>

          {/* Step 4: mflux */}
          <div className="wizard-step-card">
            <div className="wizard-step-header">
              <div className="wizard-step-title">
                <span className="wizard-step-num">4</span>
                <ImageIcon size={14} />
                <span>Image Studio (mflux)</span>
                <span className="wizard-optional-pill">Optional</span>
              </div>
              <span className={`wizard-badge ${deps?.mflux.installed ? 'ok' : 'neutral'}`}>
                <span className={`wizard-dot ${deps?.mflux.installed ? 'on' : 'off'}`} />
                {deps?.mflux.installed
                  ? deps.mflux.version
                    ? `v${deps.mflux.version}`
                    : 'Installed'
                  : 'Not installed'}
              </span>
            </div>
            {deps?.mflux.installed ? (
              <div className="settings-helper">
                {deps.mflux.flux2WeightsCached
                  ? 'FLUX.2 Klein 4B weights cached locally.'
                  : 'Binaries ready. First generation will cache FLUX.2 Klein 4B weights.'}
              </div>
            ) : (
              <>
                <div className="wizard-cmd-row">
                  <code>uv tool install --upgrade mflux</code>
                  <button
                    type="button"
                    className="wizard-copy-btn"
                    onClick={() => void copyCommand('mflux-install', 'uv tool install --upgrade mflux')}
                  >
                    {copiedKey === 'mflux-install' ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
                <div className="wizard-cmd-row" style={{ marginTop: 6 }}>
                  <code>uv tool update-shell &amp;&amp; source ~/.zshenv</code>
                  <button
                    type="button"
                    className="wizard-copy-btn"
                    onClick={() =>
                      void copyCommand('mflux-shell', 'uv tool update-shell && source ~/.zshenv')
                    }
                  >
                    {copiedKey === 'mflux-shell' ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
              </>
            )}
            {deps?.mflux.recommendSmallEncoders && (
              <div className="wizard-note">
                Since this Mac has {deps.hardware.totalRamGb} GB unified memory (&le; 18 GB), Kora enabled{' '}
                <strong>Small Text Encoder</strong> (~2.4 GB vs ~8.0 GB, 256-token prompt cap) and{' '}
                <strong>Small VAE Decoder</strong> by default to prevent memory pressure.
              </div>
            )}
          </div>

          <label className="wizard-optin-row">
            <input
              type="checkbox"
              checked={settings.autoCheckUpdates}
              onChange={(e) => onUpdateSettings({ autoCheckUpdates: e.target.checked })}
            />
            <span>
              Check GitHub for Kora updates automatically (optional, off by default for strict offline mode)
            </span>
          </label>
        </div>

        <div className="wizard-footer">
          <button
            type="button"
            className="training-btn secondary"
            onClick={() => onClose(true)}
          >
            Skip for now
          </button>
          <button
            type="button"
            className="training-btn"
            onClick={() => onClose(true)}
          >
            Open Kora
          </button>
        </div>
      </div>
    </div>
  );
}
