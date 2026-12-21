import { useCallback, useEffect, useRef, useState } from 'react';
import './IntroLoader.css';

const INTRO_SEEN_KEY = 'kora_intro_seen';
const PROGRESS_START_MS = 150;
const PROGRESS_END_MS = 1150;
const CURTAIN_EXIT_MS = 450;

interface IntroLoaderProps {
  onExitStart?: () => void;
  onComplete?: () => void;
}

function hasIntroForceParam(): boolean {
  try {
    const search = window.location.search;
    if (search && new URLSearchParams(search).get('intro') === '1') {
      return true;
    }
    const hash = window.location.hash;
    const queryIdx = hash.indexOf('?');
    if (queryIdx !== -1) {
      const hashQuery = hash.slice(queryIdx + 1);
      if (new URLSearchParams(hashQuery).get('intro') === '1') {
        return true;
      }
    }
  } catch {
    // Ignore malformed URLs
  }
  return false;
}

function isDeepSubpageHash(): boolean {
  try {
    const rawHash = window.location.hash;
    if (!rawHash || rawHash === '#' || rawHash === '#/') {
      return false;
    }
    const pathOnly = rawHash.replace(/^#/, '').split('?')[0];
    return pathOnly.length > 1 && pathOnly !== '/';
  } catch {
    return false;
  }
}

export function shouldPlayIntroOnMount(): boolean {
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
  } catch {
    // Ignore matchMedia errors
  }

  if (hasIntroForceParam()) {
    return true;
  }

  if (isDeepSubpageHash()) {
    return false;
  }

  try {
    return window.sessionStorage.getItem(INTRO_SEEN_KEY) !== '1';
  } catch {
    return true;
  }
}

function markIntroSeen(): void {
  try {
    window.sessionStorage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Ignore private browsing or storage quota errors
  }
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function getStatusLabel(progress: number): string {
  if (progress >= 78) return 'offline · ready';
  if (progress >= 38) return 'local runtime';
  return 'initializing';
}

export function IntroLoader({ onExitStart, onComplete }: IntroLoaderProps) {
  const [shouldRender, setShouldRender] = useState<boolean>(() => shouldPlayIntroOnMount());
  const [exiting, setExiting] = useState(false);
  const [progress, setProgress] = useState(0);

  const onExitStartRef = useRef(onExitStart);
  const onCompleteRef = useRef(onComplete);
  onExitStartRef.current = onExitStart;
  onCompleteRef.current = onComplete;

  const exitingRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const beginExit = useCallback((jumpToComplete: boolean) => {
    if (exitingRef.current) return;
    exitingRef.current = true;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (jumpToComplete) {
      setProgress(100);
    }

    markIntroSeen();
    document.body.style.overflow = '';
    setExiting(true);
    onExitStartRef.current?.();

    exitTimerRef.current = window.setTimeout(() => {
      setShouldRender(false);
      onCompleteRef.current?.();
    }, CURTAIN_EXIT_MS);
  }, []);

  useEffect(() => {
    if (!shouldRender) return;

    const prevOverflow = document.body.style.overflow;
    if (!exitingRef.current) {
      document.body.style.overflow = 'hidden';
    }

    const startTime = performance.now();

    const step = (now: number) => {
      if (exitingRef.current) return;
      const elapsed = now - startTime;

      if (elapsed <= PROGRESS_START_MS) {
        setProgress(0);
        rafRef.current = window.requestAnimationFrame(step);
        return;
      }

      const span = PROGRESS_END_MS - PROGRESS_START_MS;
      const raw = Math.min(1, (elapsed - PROGRESS_START_MS) / span);
      const eased = easeOutCubic(raw);
      const nextPercent = Math.round(eased * 100);
      setProgress(nextPercent);

      if (raw < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        setProgress(100);
        beginExit(false);
      }
    };

    rafRef.current = window.requestAnimationFrame(step);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        beginExit(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      document.body.style.overflow = prevOverflow;
    };
  }, [shouldRender, beginExit]);

  if (!shouldRender) {
    return null;
  }

  const logoUrl = `${import.meta.env.BASE_URL}kora-logo.svg`;
  const formattedCounter = String(progress).padStart(2, '0');
  const statusText = getStatusLabel(progress);

  return (
    <div
      className={`intro-loader ${exiting ? 'is-exiting' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Kora startup loader"
      onClick={() => beginExit(true)}
    >
      <div className="intro-vignette" aria-hidden="true" />
      <span className="intro-tick intro-tick-tl" aria-hidden="true" />
      <span className="intro-tick intro-tick-tr" aria-hidden="true" />
      <span className="intro-tick intro-tick-bl" aria-hidden="true" />
      <span className="intro-tick intro-tick-br" aria-hidden="true" />

      <div className="intro-center">
        <div className="intro-mark-wrap">
          <img
            src={logoUrl}
            alt="Kora"
            className="intro-mark-img"
            width={66}
            height={66}
          />
          <span
            className="intro-mark-sweep"
            aria-hidden="true"
            style={{
              WebkitMaskImage: `url(${logoUrl})`,
              maskImage: `url(${logoUrl})`,
            }}
          />
        </div>

        <span className="intro-wordmark">KORA</span>

        <div className="intro-telemetry">
          <div className="intro-track" aria-hidden="true">
            <div
              className="intro-bar"
              style={{ transform: `scaleX(${progress / 100})` }}
            />
          </div>
          <div className="intro-readout">
            <span className="intro-status">{statusText}</span>
            <span className="intro-counter">{formattedCounter}</span>
          </div>
        </div>

        <span className="intro-skip-hint">Click or press Esc to skip</span>
      </div>
    </div>
  );
}
