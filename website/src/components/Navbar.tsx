import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Moon, Search, Sun, X } from 'lucide-react';
import { KoraLogo } from './KoraLogo';
import { useReleaseContext } from '../config/release';

interface NavbarProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenSearch: () => void;
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

export function Navbar({ theme, onToggleTheme, onOpenSearch }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { release, notifyDownload } = useReleaseContext();

  const handleSectionLink = (sectionId: string) => {
    setMobileOpen(false);
    if (location.pathname !== '/') {
      navigate('/');
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 90);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header className="site-navbar">
      <div className="site-navbar-inner">
        <Link to="/" className="site-brand" onClick={() => setMobileOpen(false)}>
          <KoraLogo size={28} isLoading={false} />
          <span className="site-brand-wordmark">Kora</span>
        </Link>

        <nav className="site-nav-pills" aria-label="Main navigation">
          <Link
            to="/"
            className={`site-nav-pill ${location.pathname === '/' ? 'active' : ''}`}
          >
            Overview
          </Link>
          <button
            type="button"
            className="site-nav-pill"
            onClick={() => handleSectionLink('features')}
          >
            Features
          </button>
          <button
            type="button"
            className="site-nav-pill"
            onClick={() => handleSectionLink('models')}
          >
            Models
          </button>
          <Link
            to="/docs/overview"
            className={`site-nav-pill ${location.pathname.startsWith('/docs') ? 'active' : ''}`}
          >
            Docs
          </Link>
          <Link
            to="/download"
            className={`site-nav-pill ${location.pathname === '/download' ? 'active' : ''}`}
          >
            Download
          </Link>
        </nav>

        <div className="site-nav-actions">
          <button
            type="button"
            className="site-search-trigger"
            onClick={onOpenSearch}
            aria-label="Search documentation"
          >
            <Search size={14} />
            <span className="site-search-label">Search docs</span>
            <kbd className="site-kbd">⌘K</kbd>
          </button>

          <button
            type="button"
            className="site-icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          <a
            href="https://github.com/AdityaSrivastava-07/kora"
            target="_blank"
            rel="noreferrer"
            className="site-icon-btn"
            aria-label="Kora on GitHub"
            title="GitHub Repository"
          >
            <GitHubIcon />
          </a>

          <a
            href={release.dmgUrl}
            rel="noopener"
            className="site-cta-compact"
            onClick={() => notifyDownload('dmg')}
          >
            Download
          </a>

          <button
            type="button"
            className="site-icon-btn site-mobile-menu-btn"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="site-mobile-drawer">
          <Link to="/" className="site-mobile-link" onClick={() => setMobileOpen(false)}>
            Overview
          </Link>
          <button
            type="button"
            className="site-mobile-link"
            onClick={() => handleSectionLink('features')}
          >
            Features
          </button>
          <button
            type="button"
            className="site-mobile-link"
            onClick={() => handleSectionLink('models')}
          >
            Models
          </button>
          <Link
            to="/docs/overview"
            className="site-mobile-link"
            onClick={() => setMobileOpen(false)}
          >
            Documentation
          </Link>
          <a
            href={release.dmgUrl}
            rel="noopener"
            className="site-mobile-link"
            onClick={() => {
              notifyDownload('dmg');
              setMobileOpen(false);
            }}
          >
            Download {release.tag} (.dmg)
          </a>
          <Link
            to="/download"
            className="site-mobile-link"
            onClick={() => setMobileOpen(false)}
          >
            Release Notes &amp; Checksums
          </Link>
        </div>
      )}
    </header>
  );
}
