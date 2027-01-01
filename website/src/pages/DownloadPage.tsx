import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FolderArchive,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { AnimatedContent } from '../components/AnimatedContent';
import { CodeBlock } from '../components/CodeBlock';
import { ScrollReveal } from '../components/ScrollReveal';
import { useReleaseContext } from '../config/release';

export function DownloadPage() {
  const { release, notifyDownload } = useReleaseContext();

  return (
    <div className="site-container download-page">
      <div className="section-header">
        <span className="section-eyebrow">Release Archive</span>
        <ScrollReveal as="h1">Download Kora for macOS</ScrollReveal>
        <p>
          Pre-built native Apple Silicon bundle powered by your local Ollama installation and Node.js 20+.
        </p>
      </div>

      <AnimatedContent
        distance={50}
        duration={0.75}
        ease="power3.out"
        blur={0}
        trigger="mount"
      >
      <div className="download-hero-card">
        <div className="download-card-meta">
          <div>
            <div className="download-badges-row">
              <span className="model-badge">Latest Release &middot; {release.tag}</span>
              {release.publishedAt && (
                <span className="download-stat-badge">Published {release.publishedAt}</span>
              )}
              {release.downloadCount !== null && (
                <span className="download-stat-badge">
                  {release.downloadCount.toLocaleString()} downloads
                </span>
              )}
            </div>
            <ScrollReveal as="h2">
              Kora v1.2.0 — macOS Apple Silicon (arm64)
            </ScrollReveal>
            <p>
              Native Swift <code>WKWebView</code> desktop wrapper bundling Kora&apos;s production UI, SQLite Hybrid RAG server, first-run <strong>Setup Wizard</strong>, offline <strong>Image Studio</strong> (<code>mflux</code> + Model Cache Manager), Live Preview Canvas, MCP v2 client, offline Voice backend, opt-in Update Checker, and portable <code>.zip</code> backups—zero user database or model weights preloaded.
            </p>
          </div>

          <div className="download-actions-col">
            <a
              href={release.dmgUrl}
              rel="noopener"
              className="btn-primary"
              onClick={() => notifyDownload('dmg')}
            >
              <Download size={16} />
              <span>
                Download Kora {release.tag} (.dmg)
                {release.dmgSizeLabel ? ` · ${release.dmgSizeLabel}` : ''}
              </span>
            </a>

            <div className="download-secondary-links">
              <a
                href={release.zipUrl}
                rel="noopener"
                className="download-sec-link"
                onClick={() => notifyDownload('zip')}
              >
                <FolderArchive size={13} />
                <span>
                  Download .zip archive{release.zipSizeLabel ? ` (${release.zipSizeLabel})` : ''}
                </span>
              </a>
              <a
                href={release.checksumsUrl}
                rel="noopener"
                className="download-sec-link"
              >
                <FileCheck2 size={13} />
                <span>Download SHA256SUMS.txt</span>
              </a>
              <a
                href={release.releasesPageUrl}
                target="_blank"
                rel="noreferrer"
                className="download-sec-link"
              >
                <span>View all releases on GitHub</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>
        </div>

        <div className="download-highlights">
          <span>
            <CheckCircle2 size={14} /> macOS 12.0+ Apple Silicon
          </span>
          <span>
            <CheckCircle2 size={14} /> Requires Ollama &amp; Node.js 20+
          </span>
          <span>
            <ShieldCheck size={14} /> Verified via SHA256SUMS.txt
          </span>
        </div>
      </div>
      </AnimatedContent>

      <AnimatedContent distance={60} duration={0.75} ease="power3.out" blur={0} threshold={0.1}>
      <div className="download-source-banner" style={{ marginBottom: '2rem' }}>
        <div>
          <ScrollReveal as="h3">What&apos;s new in v1.2.0</ScrollReveal>
          <p>
            First official GitHub Release since <code>v1.0.0</code> — bundles <strong>Image Studio</strong> from <code>v1.1.0</code> plus the first-run <strong>Setup Wizard</strong>, <strong>Model Cache Manager</strong> &amp; <code>HF_HUB_DISABLE_XET=1</code> stability toggle, opt-in <strong>Update Checker</strong>, and portable <code>.zip</code> backups &amp; Markdown chat export.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <Link to="/docs/image-studio" className="btn-secondary">
            <span>Image Studio Guide</span>
          </Link>
          <Link to="/docs/changelog" className="btn-secondary">
            <span>Changelog</span>
          </Link>
        </div>
      </div>
      </AnimatedContent>

      <AnimatedContent
        className="download-steps-grid"
        distance={70}
        duration={0.8}
        ease="power3.out"
        blur={0}
        stagger={0.08}
        threshold={0.1}
      >
        <div className="download-step-card">
          <ScrollReveal as="h3">First Launch &amp; Gatekeeper</ScrollReveal>
          <p>
            Open-source Kora builds are ad-hoc signed without an Apple Developer notarization fee. After dragging <strong>Kora.app</strong> to <code>/Applications</code>, verify the checksum and clear quarantine:
          </p>
          <CodeBlock
            language="bash"
            label="Verify Checksum & Clear Quarantine"
            code={`shasum -a 256 ~/Downloads/Kora-v1.2.0-arm64.dmg
xattr -cr /Applications/Kora.app
open /Applications/Kora.app`}
          />
        </div>

        <div className="download-step-card">
          <ScrollReveal as="h3">Pull Local Models</ScrollReveal>
          <p>
            Install <a href="https://ollama.com/download" target="_blank" rel="noreferrer">Ollama</a> and pull the core chat, vision, and RAG embedding weights:
          </p>
          <CodeBlock
            language="bash"
            label="Recommended Ollama Pulls"
            code={`ollama pull qwen2.5:7b
ollama pull gemma4:e4b
ollama pull nomic-embed-text`}
          />
        </div>
      </AnimatedContent>

      <AnimatedContent distance={60} duration={0.75} ease="power3.out" blur={0} threshold={0.1}>
      <div className="download-table-section">
        <ScrollReveal as="h3">Requirements &amp; Footprint Overview</ScrollReveal>
        <div className="doc-table-wrap">
          <table className="doc-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>Size / Spec</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>macOS &amp; Hardware</td>
                <td>macOS 12+ Apple Silicon</td>
                <td>16 GB unified memory recommended for running one LLM + embeddings</td>
              </tr>
              <tr>
                <td>Node.js Runtime</td>
                <td>Node.js 20+ (CI tests Node 24)</td>
                <td>Install via Homebrew (<code>brew install node</code>), nvm, fnm, or Volta</td>
              </tr>
              <tr>
                <td><code>qwen2.5:7b</code></td>
                <td>~4.7 GB</td>
                <td>Fast general chat and structured tool calling</td>
              </tr>
              <tr>
                <td><code>gemma4:e4b</code></td>
                <td>~9.5 GB</td>
                <td>Multimodal screenshot Vision + native Fast / Think mode + tools</td>
              </tr>
              <tr>
                <td><code>nomic-embed-text</code></td>
                <td>~274 MB</td>
                <td>Offline Hybrid RAG PDF and document embeddings</td>
              </tr>
              <tr>
                <td><code>whisper-cpp</code> + base.en</td>
                <td>Optional (~150 MB)</td>
                <td>100% local speech-to-text dictation</td>
              </tr>
              <tr>
                <td><code>mflux</code> (Image Studio)</td>
                <td>Optional (~4.7 GB+ model cache)</td>
                <td>Local MLX image generation &amp; editing (<code>uv tool install --upgrade mflux</code>)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      </AnimatedContent>

      <AnimatedContent distance={60} duration={0.75} ease="power3.out" blur={0} threshold={0.1}>
      <div className="download-source-banner">
        <div>
          <ScrollReveal as="h3">Prefer compiling locally from source?</ScrollReveal>
          <p>
            Inspect every line of Swift, TypeScript, and Node.js before compiling <code>/Applications/Kora.app</code> on your own machine.
          </p>
        </div>
        <Link to="/docs/security-and-troubleshooting" className="btn-secondary">
          <Terminal size={15} />
          <span>Build from Source Guide</span>
        </Link>
      </div>
      </AnimatedContent>
    </div>
  );
}
