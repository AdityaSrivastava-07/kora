import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Download,
  Eye,
  Loader2,
  Maximize2,
  RefreshCw,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import type { GeneratedImageRecord, ImageGenerationProgress, Theme } from '../types';
import { ElectricBorder } from './ElectricBorder';

export function isXetDownloadError(message?: string | null): boolean {
  if (!message) return false;
  return /(?:connection reset by peer|xet|xorbs|hf\.co.*timeout|timed out.*hf\.co)/i.test(
    message
  );
}

interface GeneratedImageCardProps {
  generatedImage?: GeneratedImageRecord;
  progress?: ImageGenerationProgress;
  theme?: Theme;
  onCancelJob?: (jobId: string) => void;
  onEditImage: (image: GeneratedImageRecord) => void;
  onRegenerateVariation: (image: GeneratedImageRecord) => void;
  onInspectWithVision: (image: GeneratedImageRecord) => void;
}

export function GeneratedImageCard({
  generatedImage,
  progress,
  theme = 'dark',
  onCancelJob,
  onEditImage,
  onRegenerateVariation,
  onInspectWithVision,
}: GeneratedImageCardProps) {
  const [chain, setChain] = useState<GeneratedImageRecord[]>([]);
  const [selectedChainImage, setSelectedChainImage] = useState<GeneratedImageRecord | null>(
    null
  );
  const [compareMode, setCompareMode] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [showEnhanced, setShowEnhanced] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const displayedImage = selectedChainImage || generatedImage || null;
  const isActivelyGenerating =
    !displayedImage &&
    Boolean(progress) &&
    progress?.stage !== 'error' &&
    progress?.stage !== 'cancelled';

  useEffect(() => {
    if (!isActivelyGenerating) {
      setElapsedSec(0);
      return;
    }
    const baseTime = progress?.startedAt || Date.now();
    const updateElapsed = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - baseTime) / 1000)));
    };
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [isActivelyGenerating, progress?.startedAt]);

  useEffect(() => {
    setSelectedChainImage(null);
    setCompareMode(false);
  }, [generatedImage?.id]);

  useEffect(() => {
    if (!generatedImage?.id) {
      setChain([]);
      return;
    }
    let cancelled = false;
    void fetch(`/api/images/chain/${encodeURIComponent(generatedImage.id)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { chain?: GeneratedImageRecord[] } | null) => {
        if (!cancelled && data && Array.isArray(data.chain) && data.chain.length > 1) {
          setChain(data.chain);
        } else if (!cancelled) {
          setChain([]);
        }
      })
      .catch(() => {
        if (!cancelled) setChain([]);
      });
    return () => {
      cancelled = true;
    };
  }, [generatedImage?.id]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  // Active in-progress card
  if (!displayedImage && progress && progress.stage !== 'error' && progress.stage !== 'cancelled') {
    const aspectStyle =
      progress.width && progress.height
        ? { aspectRatio: `${progress.width} / ${progress.height}` }
        : { aspectRatio: '1 / 1' };

    return (
      <ElectricBorder
        className="gen-image-electric-wrap"
        color="#7df9ff"
        speed={1.35}
        chaos={0.55}
        spread={0.55}
        strands={3}
        thickness={1.5}
        glow={0.65}
        intensity={0.85}
        arcs={1}
        flicker={0.45}
        borderRadius={16}
        theme={theme}
        active={true}
      >
      <div className="gen-image-card loading" style={aspectStyle} role="status" aria-live="polite">
        <div className="gen-image-shimmer" />
        <div className="gen-image-loading-inner">
          <Loader2 size={22} className="spin-icon" />
          <div className="gen-image-stage-text">
            {progress.message || 'Preparing local image generator…'}
          </div>
          {typeof progress.percent === 'number' && (
            <div className="gen-image-progress-track" aria-label="Generation progress">
              <div
                className="gen-image-progress-fill"
                style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
              />
            </div>
          )}
          <div className="gen-image-loading-meta">
            {progress.model && <span>{progress.model}</span>}
            {progress.width && progress.height && (
              <span>
                {progress.width}×{progress.height}
              </span>
            )}
            <span>
              {elapsedSec >= 60
                ? `${Math.floor(elapsedSec / 60)}m ${String(elapsedSec % 60).padStart(2, '0')}s`
                : `${elapsedSec}s`}
            </span>
          </div>
          {onCancelJob && progress.jobId && (
            <button
              type="button"
              className="gen-image-cancel-btn"
              onClick={() => onCancelJob(progress.jobId)}
            >
              <Square size={12} fill="currentColor" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>
      </ElectricBorder>
    );
  }

  if (!displayedImage) return null;

  const activeIdx = chain.findIndex((item) => item.id === displayedImage.id);
  const parentRecord =
    displayedImage.parentImageId && chain.length > 0
      ? chain.find((c) => c.id === displayedImage.parentImageId) ||
        (activeIdx > 0 ? chain[activeIdx - 1] : null)
      : null;

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(
        displayedImage.enhancedPrompt || displayedImage.prompt
      );
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="gen-image-wrap">
      {chain.length > 1 && (
        <div className="gen-image-chain" aria-label="Image edit versions">
          {chain.map((node, index) => (
            <button
              key={node.id}
              type="button"
              className={`gen-chain-pill ${node.id === displayedImage.id ? 'active' : ''}`}
              onClick={() => {
                setSelectedChainImage(node);
                setCompareMode(false);
              }}
              title={node.prompt}
            >
              v{index + 1}
            </button>
          ))}
        </div>
      )}

      <div className="gen-image-frame">
        {compareMode && parentRecord ? (
          <div className="gen-compare-box">
            <img
              src={displayedImage.url}
              alt={displayedImage.prompt}
              className="gen-compare-base"
            />
            <div
              className="gen-compare-overlay"
              style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
            >
              <img
                src={parentRecord.url}
                alt={parentRecord.prompt}
                className="gen-compare-before"
              />
            </div>
            <div
              className="gen-compare-divider"
              style={{ left: `${compareSplit}%` }}
            />
            <span className="gen-compare-badge before">Before</span>
            <span className="gen-compare-badge after">After</span>
            <input
              type="range"
              min={0}
              max={100}
              value={compareSplit}
              onChange={(e) => setCompareSplit(Number(e.target.value))}
              className="gen-compare-range"
              aria-label="Compare before and after"
            />
          </div>
        ) : (
          <button
            type="button"
            className="gen-image-zoom-trigger"
            onClick={() => setLightboxOpen(true)}
            title="Click to inspect full resolution"
          >
            <img
              src={displayedImage.url}
              alt={displayedImage.prompt}
              className="gen-image-img"
              loading="lazy"
            />
            <span className="gen-image-zoom-badge">
              <Maximize2 size={13} />
            </span>
          </button>
        )}
      </div>

      <div className="gen-image-meta">
        <span>{displayedImage.model}</span>
        <span>·</span>
        <span>
          {displayedImage.width}×{displayedImage.height}
        </span>
        {displayedImage.steps ? (
          <>
            <span>·</span>
            <span>{displayedImage.steps} steps</span>
          </>
        ) : null}
        {displayedImage.seed !== null && displayedImage.seed !== undefined ? (
          <>
            <span>·</span>
            <span>seed {displayedImage.seed}</span>
          </>
        ) : null}
        {displayedImage.durationMs ? (
          <>
            <span>·</span>
            <span>{(displayedImage.durationMs / 1000).toFixed(1)}s</span>
          </>
        ) : null}
      </div>

      {displayedImage.enhancedPrompt && (
        <div className="gen-enhanced-wrap">
          <button
            type="button"
            className="gen-enhanced-toggle"
            onClick={() => setShowEnhanced((s) => !s)}
          >
            <span>Enhanced prompt</span>
            {showEnhanced ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
          {showEnhanced && (
            <div className="gen-enhanced-body">{displayedImage.enhancedPrompt}</div>
          )}
        </div>
      )}

      <div className="gen-image-actions">
        <button
          type="button"
          className="gen-action-pill"
          onClick={() => onEditImage(displayedImage)}
          title="Edit this image with a follow-up instruction"
        >
          <Wand2 size={13} />
          <span>Edit</span>
        </button>

        <button
          type="button"
          className="gen-action-pill"
          onClick={() => onRegenerateVariation(displayedImage)}
          title="Generate a new variation with a fresh random seed"
        >
          <RefreshCw size={13} />
          <span>Variation</span>
        </button>

        {parentRecord && (
          <button
            type="button"
            className={`gen-action-pill ${compareMode ? 'active' : ''}`}
            onClick={() => setCompareMode((m) => !m)}
            title="Toggle before / after comparison slider"
          >
            <Columns2 size={13} />
            <span>Compare</span>
          </button>
        )}

        <button
          type="button"
          className="gen-action-pill"
          onClick={() => onInspectWithVision(displayedImage)}
          title="Attach this image in Chat to analyze with your local Vision model"
        >
          <Eye size={13} />
          <span>Ask Vision</span>
        </button>

        <a
          href={`${displayedImage.url}?download=1`}
          download={`kora-${displayedImage.id}.png`}
          className="gen-action-pill"
          title="Download PNG"
        >
          <Download size={13} />
          <span>Download</span>
        </a>

        <button
          type="button"
          className="gen-action-pill"
          onClick={() => {
            void handleCopyPrompt();
          }}
          title="Copy prompt"
        >
          {copiedPrompt ? <Check size={13} /> : <Copy size={13} />}
          <span>{copiedPrompt ? 'Copied' : 'Prompt'}</span>
        </button>
      </div>

      {lightboxOpen && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Generated image preview"
          onClick={() => setLightboxOpen(false)}
        >
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close preview"
            >
              <X size={20} />
            </button>
            <img
              src={displayedImage.url}
              alt={displayedImage.prompt}
              className="lightbox-img"
            />
            <div className="lightbox-caption">
              {displayedImage.prompt} ({displayedImage.model} · {displayedImage.width}×
              {displayedImage.height})
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
