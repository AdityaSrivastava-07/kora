import { Link } from 'react-router-dom';
import { useReleaseContext } from '../config/release';
import { KoraLogo } from './KoraLogo';
import { ScrollReveal } from './ScrollReveal';

export function Footer() {
  const { release } = useReleaseContext();

  return (
    <footer className="site-footer">
      <div className="site-container">
        <div className="site-footer-grid">
          <div className="site-footer-brand-col">
            <Link to="/" className="site-brand">
              <KoraLogo size={26} isLoading={false} />
              <span className="site-brand-wordmark">Kora</span>
            </Link>
            <p className="site-footer-tagline">
              Private, offline-first AI workbench for macOS. Powered by local Ollama models, SQLite Hybrid RAG, and native Apple Silicon tooling.
            </p>
          </div>

          <div className="site-footer-col">
            <ScrollReveal as="h4">Product</ScrollReveal>
            <Link to="/">Overview</Link>
            <Link to="/download">Download {release.tag}</Link>
            <Link to="/docs/models">Model Setup</Link>
            <Link to="/docs/core-features">Capabilities</Link>
          </div>

          <div className="site-footer-col">
            <ScrollReveal as="h4">Documentation</ScrollReveal>
            <Link to="/docs/overview">Architecture</Link>
            <Link to="/docs/installation">Installation</Link>
            <Link to="/docs/tools-and-mcp">Tools &amp; MCP v2</Link>
            <Link to="/docs/voice">Offline Voice</Link>
            <Link to="/docs/fine-tuning">LoRA Fine-Tuning</Link>
          </div>

          <div className="site-footer-col">
            <ScrollReveal as="h4">Developers</ScrollReveal>
            <a
              href="https://github.com/AdityaSrivastava-07/kora"
              target="_blank"
              rel="noreferrer"
            >
              GitHub Repository
            </a>
            <a
              href="https://github.com/AdityaSrivastava-07/kora/releases/latest"
              target="_blank"
              rel="noreferrer"
            >
              Latest Release
            </a>
            <a
              href="https://github.com/AdityaSrivastava-07/kora/issues"
              target="_blank"
              rel="noreferrer"
            >
              Issue Tracker
            </a>
            <Link to="/docs/security-and-troubleshooting">Security &amp; Build</Link>
          </div>

          <div className="site-footer-col">
            <ScrollReveal as="h4">Project</ScrollReveal>
            <a
              href="https://github.com/AdityaSrivastava-07/kora/blob/main/LICENSE"
              target="_blank"
              rel="noreferrer"
            >
              MIT License
            </a>
            <a
              href="https://github.com/AdityaSrivastava-07/kora/blob/main/SECURITY.md"
              target="_blank"
              rel="noreferrer"
            >
              Security Policy
            </a>
            <a
              href="https://github.com/AdityaSrivastava-07/kora/blob/main/CONTRIBUTING.md"
              target="_blank"
              rel="noreferrer"
            >
              Contributing
            </a>
            <a
              href="https://github.com/AdityaSrivastava-07/kora/blob/main/CHANGELOG.md"
              target="_blank"
              rel="noreferrer"
            >
              Changelog
            </a>
          </div>
        </div>

        <div className="site-footer-bottom">
          <span>Built by Aditya Srivastava · MIT License</span>
          <span>100% Local-First · Zero Cloud Telemetry</span>
        </div>
      </div>
    </footer>
  );
}
