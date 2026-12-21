import { flushSync } from 'react-dom';

export type ResolvedTheme = 'dark' | 'light';

export interface PulseOptions {
  buttonEl: HTMLElement | null;
  currentTheme: ResolvedTheme;
  nextTheme: ResolvedTheme;
  commitTheme: (theme: ResolvedTheme) => void;
}

export function normalizeTheme(theme: string | undefined): ResolvedTheme {
  if (theme === 'light') return 'light';
  if (theme === 'dark') return 'dark';
  try {
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

let isTransitioning = false;

export function toggleThemeWithPulse({
  buttonEl,
  currentTheme,
  nextTheme,
  commitTheme,
}: PulseOptions): void {
  if (currentTheme === nextTheme) return;

  const prefersReduced =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => {
      ready: Promise<void>;
      finished: Promise<void>;
    };
  };
  const supportsVT =
    typeof document !== 'undefined' && typeof docWithVT.startViewTransition === 'function';

  if (prefersReduced || !supportsVT || !buttonEl) {
    commitTheme(nextTheme);
    return;
  }

  // Prevent rapid-click race conditions and stuck classes
  if (isTransitioning) {
    commitTheme(nextTheme);
    return;
  }

  const rect = buttonEl.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  // Light -> Dark expands new dark layer outward
  // Dark -> Light shrinks old dark layer back into the button
  const isShrinking = currentTheme === 'dark' && nextTheme === 'light';
  const root = document.documentElement;

  isTransitioning = true;
  root.classList.add('theme-pulse-switching');
  root.dataset.themeTransition = isShrinking ? 'shrink' : 'expand';

  let transition: { ready: Promise<void>; finished: Promise<void> };
  try {
    transition = docWithVT.startViewTransition(() => {
      flushSync(() => {
        commitTheme(nextTheme);
      });
    });
  } catch {
    root.classList.remove('theme-pulse-switching');
    delete root.dataset.themeTransition;
    isTransitioning = false;
    commitTheme(nextTheme);
    return;
  }

  transition.ready
    .then(() => {
      if (isShrinking) {
        root.animate(
          {
            clipPath: [
              `circle(${endRadius}px at ${x}px ${y}px)`,
              `circle(0px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 560,
            easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
            fill: 'forwards',
            pseudoElement: '::view-transition-old(root)',
          }
        );
      } else {
        root.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 620,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      }
    })
    .catch(() => {});

  transition.finished
    .catch(() => {})
    .finally(() => {
      root.classList.remove('theme-pulse-switching');
      delete root.dataset.themeTransition;
      isTransitioning = false;
    });
}
