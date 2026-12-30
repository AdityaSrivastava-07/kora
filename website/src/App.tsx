import { useCallback, useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DownloadHelperToast } from './components/DownloadHelperToast';
import { Footer } from './components/Footer';
import { GradualBlur } from './components/GradualBlur';
import { IntroLoader, shouldPlayIntroOnMount } from './components/IntroLoader';
import { Navbar } from './components/Navbar';
import { SearchModal } from './components/SearchModal';
import { ReleaseProvider } from './config/release';
import { DocsPage } from './pages/DocsPage';
import { DownloadPage } from './pages/DownloadPage';
import { HomePage } from './pages/HomePage';
import { toggleThemeWithPulse, type ResolvedTheme } from './utils/toggleThemeWithPulse';

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem('kora-site-theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [introPhase, setIntroPhase] = useState<'active' | 'revealing' | 'done'>(() =>
    shouldPlayIntroOnMount() ? 'active' : 'done'
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('kora-site-theme', theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleToggleTheme = useCallback(
    (buttonEl: HTMLElement | null) => {
      const nextTheme: ResolvedTheme = theme === 'dark' ? 'light' : 'dark';
      toggleThemeWithPulse({
        buttonEl,
        currentTheme: theme,
        nextTheme,
        commitTheme: (resolved) => {
          document.documentElement.setAttribute('data-theme', resolved);
          try {
            window.localStorage.setItem('kora-site-theme', resolved);
          } catch {
            // Ignore storage failures
          }
          setTheme(resolved);
        },
      });
    },
    [theme]
  );

  const shellPhaseClass =
    introPhase === 'active'
      ? 'intro-active'
      : introPhase === 'revealing'
        ? 'intro-revealing'
        : '';

  return (
    <HashRouter>
      <ReleaseProvider>
        <IntroLoader
          onExitStart={() => setIntroPhase('revealing')}
          onComplete={() => setIntroPhase('done')}
        />
        <div className={`site-shell ${shellPhaseClass}`.trim()}>
          <Navbar
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onOpenSearch={() => setSearchOpen(true)}
            navIntroReady={introPhase !== 'active'}
          />
          <main className="site-main">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/docs" element={<Navigate to="/docs/overview" replace />} />
              <Route path="/docs/:slug" element={<DocsPage />} />
              <Route path="/download" element={<DownloadPage />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </main>
          <Footer />
          <GradualBlur
            target="page"
            position="bottom"
            height="4.5rem"
            strength={1.5}
            layers={4}
            curve="bezier"
            exponential
            tint={
              theme === 'dark'
                ? 'rgba(11, 12, 14, 0.72)'
                : 'rgba(255, 255, 255, 0.78)'
            }
            autoHide
            zIndex={30}
          />
          <DownloadHelperToast />
          <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
        </div>
      </ReleaseProvider>
    </HashRouter>
  );
}

export default App;
