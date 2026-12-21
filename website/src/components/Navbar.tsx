import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, type LinkProps } from 'react-router-dom';
import { Moon, Search, Sun } from 'lucide-react';
import { useReleaseContext } from '../config/release';
import { PillNav, type PillNavItem } from './PillNav';

interface NavbarProps {
  theme: 'dark' | 'light';
  onToggleTheme: (buttonEl: HTMLElement | null) => void;
  onOpenSearch: () => void;
  navIntroReady?: boolean;
}

interface RouterLinkProps extends Omit<LinkProps, 'to'> {
  href?: string;
}

const NAV_ITEMS: PillNavItem[] = [
  { label: 'Overview', href: '/' },
  { label: 'Features', href: '#features' },
  { label: 'Models', href: '#models' },
  { label: 'Docs', href: '/docs/overview' },
  { label: 'Download', href: '/download' },
];

function RouterLink({ href = '/', children, ...rest }: RouterLinkProps) {
  if (href.startsWith('#') || href.startsWith('http')) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <Link to={href} {...rest}>
      {children}
    </Link>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

export function Navbar({
  theme,
  onToggleTheme,
  onOpenSearch,
  navIntroReady = true,
}: NavbarProps) {
  const [activeSection, setActiveSection] = useState<'features' | 'models' | null>(null);
  const [pulsing, setPulsing] = useState(false);
  const themeBtnRef = useRef<HTMLButtonElement | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const { release, notifyDownload } = useReleaseContext();

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (location.pathname !== '/') {
      setActiveSection(null);
    }
  }, [location.pathname]);

  const handleSectionLink = (sectionId: 'features' | 'models') => {
    setActiveSection(sectionId);
    if (location.pathname !== '/') {
      navigate('/');
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 90);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleItemClick = (
    item: PillNavItem,
    _index: number,
    event: MouseEvent<HTMLElement>
  ) => {
    if (item.href === '#features' || item.href === '#models') {
      event.preventDefault();
      handleSectionLink(item.href.slice(1) as 'features' | 'models');
      return;
    }
    if (item.href === '/') {
      setActiveSection(null);
      if (location.pathname === '/') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const handleLogoClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    try {
      window.sessionStorage.removeItem('kora_intro_seen');
    } catch {
      // Ignore storage errors
    }
    window.history.replaceState(null, '', `${import.meta.env.BASE_URL}#/`);
    window.location.reload();
  };

  const activeHref = location.pathname.startsWith('/docs')
    ? '/docs/overview'
    : location.pathname === '/download'
      ? '/download'
      : activeSection
        ? `#${activeSection}`
        : '/';

  const darkMonochromeOverrides =
    theme === 'dark'
      ? ({
          '--pn-tile': 'linear-gradient(180deg, #25282e 0%, #181a1e 100%)',
          '--pn-solid': '#181a1e',
        } as CSSProperties)
      : undefined;

  return (
    <header className="site-navbar">
      <div className="site-navbar-inner">
        <div className="site-pill-nav-wrap">
          <PillNav
            key={navIntroReady ? 'nav-live' : 'nav-hold'}
            logo={`${import.meta.env.BASE_URL}kora-mark.svg`}
            logoAlt="Kora"
            logoHref="/"
            onLogoClick={handleLogoClick}
            items={NAV_ITEMS}
            activeHref={activeHref}
            onItemClick={handleItemClick}
            linkComponent={RouterLink}
            theme={theme}
            layout="split"
            size="md"
            surface="glass"
            itemStyle="pill"
            hoverEffect="fill"
            indicator="dot"
            intro={navIntroReady}
            barColor={
              theme === 'dark'
                ? 'rgba(20, 22, 26, 0.88)'
                : 'rgba(240, 243, 247, 0.92)'
            }
            highlightColor={theme === 'dark' ? '#f5f5f7' : '#111315'}
            highlightTextColor={theme === 'dark' ? '#0b0c0e' : '#ffffff'}
            textColor={theme === 'dark' ? '#f5f5f7' : '#111315'}
            style={darkMonochromeOverrides}
            ariaLabel="Main navigation"
          />
        </div>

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
            ref={themeBtnRef}
            type="button"
            className="site-icon-btn theme-toggle-pulse"
            data-pulsing={pulsing ? 'true' : undefined}
            onClick={(event) => {
              if (pulseTimerRef.current !== null) {
                window.clearTimeout(pulseTimerRef.current);
              }
              setPulsing(false);
              window.requestAnimationFrame(() => {
                setPulsing(true);
              });
              pulseTimerRef.current = window.setTimeout(() => {
                setPulsing(false);
                pulseTimerRef.current = null;
              }, 560);
              onToggleTheme(event.currentTarget);
            }}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            <span key={theme} className="theme-toggle-icon">
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </span>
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
        </div>
      </div>
    </header>
  );
}
