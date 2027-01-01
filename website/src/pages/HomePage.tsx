import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Layers,
  Lock,
  Mic,
  Plug,
  Play,
  Sliders,
  Sparkles,
  Terminal,
  Volume2,
  Wrench,
} from 'lucide-react';
import { AnimatedContent } from '../components/AnimatedContent';
import { CodeBlock } from '../components/CodeBlock';
import { KoraLogo } from '../components/KoraLogo';
import { ScrollReveal, refreshScrollReveal } from '../components/ScrollReveal';
import { useReleaseContext } from '../config/release';

type ShowcaseTabId = 'think' | 'image' | 'canvas' | 'rag' | 'tools' | 'voice';
type InstallTabId = 'dmg' | 'homebrew' | 'mflux' | 'source';

const SHOWCASE_TABS: { id: ShowcaseTabId; label: string }[] = [
  { id: 'think', label: 'Fast / Think Mode' },
  { id: 'image', label: 'Image Studio' },
  { id: 'canvas', label: 'Live Canvas' },
  { id: 'rag', label: 'Memory & RAG' },
  { id: 'tools', label: 'Local Tools & MCP' },
  { id: 'voice', label: 'Offline Voice' },
];

const MODEL_CARDS = [
  {
    tag: 'kora:latest',
    badge: 'Custom LoRA Tune',
    size: '~4.7 GB',
    highlight: 'Fine-tuned on 200+ curated examples for concise Kora identity & clean coding style.',
    capabilities: ['Text', 'Tools', 'Q4_K_M GGUF'],
    command: 'cp Modelfile.example Modelfile && ollama create kora -f Modelfile',
    note: 'Built locally from qwen2.5:7b via the Fine-Tuning Guide',
  },
  {
    tag: 'gemma4:e4b',
    badge: 'Multimodal + Thinking',
    size: '~9.5 GB',
    highlight: 'Native Fast / Think toggle, screenshot vision understanding, and structured tool calling.',
    capabilities: ['Vision', 'Thinking', 'Tools'],
    command: 'ollama pull gemma4:e4b',
    note: 'Ideal flagship local model on 16 GB+ Apple Silicon',
  },
  {
    tag: 'qwen2.5:7b',
    badge: 'Fast Text Base',
    size: '~4.7 GB',
    highlight: 'Low-latency coding, reasoning, and reliable structured function calling with light RAM use.',
    capabilities: ['Text', 'Tools', 'Fast'],
    command: 'ollama pull qwen2.5:7b',
    note: 'Recommended lightweight default chat model',
  },
  {
    tag: 'nomic-embed-text',
    badge: 'Vector Embeddings',
    size: '~274 MB',
    highlight: 'Generates 768-dimensional embeddings locally inside SQLite for Hybrid FTS5 + vector RAG.',
    capabilities: ['Embeddings', '768-dim', 'Hybrid RAG'],
    command: 'ollama pull nomic-embed-text',
    note: 'Required for offline PDF & document search',
  },
  {
    tag: 'flux2-klein-4b-mflux-q4',
    badge: 'Image Studio Default',
    size: '~4.7 GB Q4',
    highlight: 'Offline Apple Silicon image generation & multi-turn editing via mflux with small encoder & decoder ON by default.',
    capabilities: ['Image Gen', 'Edit', '16 GB Friendly'],
    command: 'uv tool install --upgrade mflux',
    note: 'M4 16 GB 512×512 Draft: ~23 s gen / ~40 s edit',
  },
];

const MILESTONE_CARDS = [
  {
    date: 'v1.2.0 · Jan 1, 2027',
    title: 'Setup Wizard & Cache Manager',
    desc: 'Guided hardware/disk/dependency checklist with streaming gemma4:e4b pull, HF incomplete shard cleanup, and HF_HUB_DISABLE_XET=1 stability toggle.',
    to: '/docs/setup-backups-updates',
  },
  {
    date: 'v1.2.0 · Jan 1, 2027',
    title: 'Opt-In Updates & Portable Backups',
    desc: 'Offline-first GitHub update checker (off by default), Obsidian-ready Markdown chat export, and secret-stripped .zip backup/restore.',
    to: '/docs/setup-backups-updates',
  },
  {
    date: 'v1.1.0 · Dec 21, 2026',
    title: 'Offline Image Studio (mflux)',
    desc: 'Local Apple Silicon generation & multi-turn editing, verified Ollama /api/ps unload, SSE progress stages, Before/After compare, and Images gallery.',
    to: '/docs/image-studio',
  },
  {
    date: 'v1.1.0 · Dec 21, 2026',
    title: 'Directional Theme Pulse & Docs',
    desc: 'View Transitions Light/Dark pulse across Kora.app and docs, monochrome IntroLoader, pinned floating PillNav, and full release changelog.',
    to: '/docs/changelog',
  },
  {
    date: 'v1.0.0 · 2026',
    title: 'Native Thinking & Vision',
    desc: 'Dynamic /api/show capability badges drive the Fast | Think toggle and raw Base64 image understanding.',
    to: '/docs/core-features',
  },
  {
    date: 'v1.0.0 · 2026',
    title: 'SQLite Hybrid RAG & Memory',
    desc: 'Single-file kora.db combining WAL persistence, sanitized FTS5 search, sqlite-vec cosine similarity, and RRF.',
    to: '/docs/core-features',
  },
  {
    date: 'v1.0.0 · 2026',
    title: 'Locked Artifact Canvas',
    desc: 'Split-screen HTML/SVG/CSS/JS live preview inside sandbox="allow-scripts allow-forms" with strict offline CSP.',
    to: '/docs/security-and-troubleshooting',
  },
  {
    date: 'v1.0.0 · 2026',
    title: 'Local Tools & MCP v2 Host',
    desc: 'Restricted mathjs evaluator, symlink-safe Notes search, Apple Events, and @modelcontextprotocol/client v2.',
    to: '/docs/tools-and-mcp',
  },
  {
    date: 'v1.0.0 · 2026',
    title: 'Offline Voice Workbench',
    desc: 'In-browser 16 kHz PCM capture for whisper.cpp paired with zero-download macOS say and optional Kokoro-82M.',
    to: '/docs/voice',
  },
  {
    date: 'v1.0.0 · 2026',
    title: 'MLX LoRA Pipeline',
    desc: 'Passive Thumbs Up dataset curation exporting shuffled 90/10 train/valid JSONL splits for Apple Silicon fine-tuning.',
    to: '/docs/fine-tuning',
  },
];

function PullButton({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      className="model-pull-btn"
      onClick={() => {
        void navigator.clipboard?.writeText(command);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }}
      title="Copy command"
    >
      <code>{command}</code>
      <span className="model-pull-icon">
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </span>
    </button>
  );
}

export function HomePage() {
  const { release, notifyDownload } = useReleaseContext();
  const [activeTab, setActiveTab] = useState<ShowcaseTabId>('think');
  const [installTab, setInstallTab] = useState<InstallTabId>('dmg');
  const [thoughtOpen, setThoughtOpen] = useState(true);
  const [canvasCount, setCanvasCount] = useState(1);

  useEffect(() => {
    refreshScrollReveal();
  }, [activeTab, installTab]);

  return (
    <div className="home-page">
      {/* Hero Section */}
      <section className="hero-section">
        <div className="hero-radial-glow" aria-hidden="true" />
        <div className="site-container hero-inner">
          <Link to="/docs/changelog" className="hero-eyebrow">
            <KoraLogo size={20} isLoading={true} speed={0.7} />
            <span>v1.2.0 &middot; Onboarding, Reliability &amp; Portability &rarr;</span>
          </Link>

          <ScrollReveal as="h1" containerClassName="hero-title">
            Private intelligence, built for your device.
          </ScrollReveal>

          <p className="hero-subtitle">
            Kora is a native macOS <code>WKWebView</code> AI workbench backed by Ollama, single-file SQLite Hybrid RAG, a sandboxed Live Preview Canvas, local MCP v2 tools, and offline <code>whisper.cpp</code> voice. Zero API keys. Zero cloud telemetry.
          </p>

          <div className="hero-cta-row">
            <a
              href={release.dmgUrl}
              rel="noopener"
              className="btn-primary"
              onClick={() => notifyDownload('dmg')}
            >
              <Download size={16} />
              <span>
                Download for macOS{release.dmgSizeLabel ? ` (${release.dmgSizeLabel})` : ''}
              </span>
            </a>
            <Link to="/docs/overview" className="btn-secondary">
              <span>Read Documentation</span>
              <ArrowRight size={15} />
            </Link>
            <a
              href="https://github.com/AdityaSrivastava-07/kora"
              target="_blank"
              rel="noreferrer"
              className="btn-ghost"
            >
              <span>View on GitHub</span>
              <ExternalLink size={14} />
            </a>
          </div>

          {/* Interactive Product Showcase Frame */}
          <AnimatedContent
            distance={60}
            duration={0.8}
            ease="power3.out"
            blur={0}
            trigger="mount"
            delay={0.08}
          >
          <div className="showcase-frame">
            <div className="showcase-topbar">
              <div className="showcase-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div className="showcase-tabs" role="tablist" aria-label="Interactive feature previews">
                {SHOWCASE_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === t.id}
                    className={`showcase-tab ${activeTab === t.id ? 'active' : ''}`}
                    onClick={() => setActiveTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="showcase-badge-right">127.0.0.1:3001 &middot; Local</div>
            </div>

            <div className="showcase-stage">
              {activeTab === 'think' && (
                <div className="mock-chat-view">
                  <div className="mock-msg-user">
                    Compare greedy coin change vs dynamic programming with coins [1, 3, 4] for target 6.
                  </div>
                  <div className="mock-msg-assistant">
                    <div className="mock-avatar">
                      <KoraLogo size={26} isLoading={false} />
                    </div>
                    <div className="mock-assistant-col">
                      <button
                        type="button"
                        className="mock-thought-pill"
                        onClick={() => setThoughtOpen((p) => !p)}
                      >
                        <Brain size={13} />
                        <span>Thought for 3 s</span>
                        {thoughtOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                      {thoughtOpen && (
                        <div className="mock-thought-box">
                          Greedy selects largest denomination first: 4, then 1, then 1 (3 coins total). Optimal DP checks subproblems dp[6 - c]: dp[3] + 1 = 2 coins using 3 + 3.
                        </div>
                      )}
                      <p className="mock-reply-text">
                        Greedy picks <code>4 + 1 + 1</code> (<strong>3 coins</strong>), whereas Dynamic Programming evaluates all subproblems and finds <code>3 + 3</code> (<strong>2 coins</strong>).
                      </p>
                      <div className="mock-pill-footer">
                        <span>gemma4:e4b &middot; Think Mode</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'image' && (
                <div className="mock-chat-view">
                  <div className="mock-msg-user">
                    Minimalist brushed aluminum desk lamp on warm walnut wood, morning window light.
                  </div>
                  <div className="mock-msg-assistant">
                    <div className="mock-avatar">
                      <KoraLogo size={26} isLoading={false} />
                    </div>
                    <div className="mock-assistant-col">
                      <div className="mock-tool-pills">
                        <div className="mock-tool-pill">
                          <Check size={12} />
                          <ImageIcon size={12} />
                          <span>flux2-klein-4b-mflux-q4 &middot; 512×512 Draft</span>
                          <span className="mock-ms">23.1 s</span>
                        </div>
                        <div className="mock-tool-pill">
                          <Check size={12} />
                          <span>Ollama unloaded via /api/ps</span>
                        </div>
                      </div>
                      <p className="mock-reply-text">
                        Generated offline on Apple Silicon with <code>--small-text-encoder</code> and <code>--small-decoder</code>. Click <strong>Edit</strong> to iterate (<code>~40 s</code>), scrub the Before/After Compare slider, or hand off to <strong>Ask Vision</strong>.
                      </p>
                      <div className="mock-pill-footer">
                        <span>mflux v0.25+ &middot; 4 steps &middot; --no-exif</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'canvas' && (
                <div className="mock-canvas-split">
                  <div className="mock-canvas-left">
                    <div className="mock-code-card">
                      <div className="mock-code-card-head">
                        <span>html + bundled css &amp; js</span>
                        <span className="mock-preview-chip">
                          <Play size={11} /> Preview
                        </span>
                      </div>
                      <pre className="mock-mini-pre">{`<div class="card">\n  <span id="count">${canvasCount}</span>\n  <button id="inc">+1</button>\n</div>`}</pre>
                    </div>
                    <div className="mock-csp-note">
                      <Lock size={13} />
                      <span>sandbox=&quot;allow-scripts allow-forms&quot; &middot; Offline CSP enforced</span>
                    </div>
                  </div>
                  <div className="mock-canvas-right">
                    <div className="mock-canvas-header">
                      <span>widget.html</span>
                      <span className="mock-bundle-tag">Bundled CSS + JS</span>
                    </div>
                    <div className="mock-canvas-body">
                      <div className="mock-widget-demo">
                        <span className="mock-widget-num">{canvasCount}</span>
                        <button
                          type="button"
                          className="mock-widget-btn"
                          onClick={() => setCanvasCount((c) => c + 1)}
                        >
                          +1
                        </button>
                      </div>
                    </div>
                    <div className="mock-canvas-console">
                      <code>LOG counter ready</code>
                      <code>LOG Count: {canvasCount}</code>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'rag' && (
                <div className="mock-chat-view">
                  <div className="mock-msg-user">
                    What port and codename were decided in kora-notes.pdf?
                  </div>
                  <div className="mock-msg-assistant">
                    <div className="mock-avatar">
                      <KoraLogo size={26} isLoading={false} />
                    </div>
                    <div className="mock-assistant-col">
                      <div className="mock-memory-badge">
                        <Sparkles size={12} />
                        <span>Memory injected: Stack: TypeScript + SQLite</span>
                      </div>
                      <p className="mock-reply-text">
                        Project Nebula uses launch codename <strong>AURORA-42</strong> and binds local port <strong>9443</strong>, cited from <code>kora-notes.pdf</code>.
                      </p>
                      <div className="mock-sources-pill">
                        <FileText size={13} />
                        <span>Sources (1 file)</span>
                        <span className="mock-rrf-tag">hybrid · FTS5 + sqlite-vec RRF</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'tools' && (
                <div className="mock-chat-view">
                  <div className="mock-msg-user">
                    What is today&apos;s date locally and what does (1234 * 17) + 89 equal?
                  </div>
                  <div className="mock-msg-assistant">
                    <div className="mock-avatar">
                      <KoraLogo size={26} isLoading={false} />
                    </div>
                    <div className="mock-assistant-col">
                      <div className="mock-tool-pills">
                        <div className="mock-tool-pill">
                          <Check size={12} />
                          <Wrench size={12} />
                          <span>get_current_datetime</span>
                          <span className="mock-ms">14 ms</span>
                        </div>
                        <div className="mock-tool-pill">
                          <Check size={12} />
                          <Wrench size={12} />
                          <span>calculate</span>
                          <span className="mock-ms">4 ms</span>
                        </div>
                      </div>
                      <p className="mock-reply-text">
                        Evaluated locally via restricted <code>mathjs</code> and device clock: result is <strong>21067</strong>.
                      </p>
                      <div className="mock-pill-footer">
                        <span>Web Search: OFF &middot; MCP v2 Ready</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'voice' && (
                <div className="mock-voice-stage">
                  <div className="mock-voice-card">
                    <div className="mock-voice-row">
                      <div className="mock-mic-badge">
                        <Mic size={16} />
                        <span>16 kHz Mono PCM &rarr; whisper-cli</span>
                      </div>
                      <div className="mock-waveform" aria-hidden="true">
                        <span style={{ height: '35%' }} />
                        <span style={{ height: '75%' }} />
                        <span style={{ height: '55%' }} />
                        <span style={{ height: '92%' }} />
                        <span style={{ height: '48%' }} />
                        <span style={{ height: '80%' }} />
                        <span style={{ height: '40%' }} />
                      </div>
                    </div>
                    <p className="mock-voice-transcript">
                      &ldquo;Summarize the architecture changes from our SQLite migration.&rdquo;
                    </p>
                    <div className="mock-voice-engines">
                      <span className="mock-engine-pill">
                        <Volume2 size={13} /> macOS say (Zero-Download)
                      </span>
                      <span className="mock-engine-pill">Kokoro-82M Neural Offline</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          </AnimatedContent>
        </div>
      </section>

      {/* Three-Pillar Value Strip */}
      <section className="section-band">
        <div className="site-container">
          <AnimatedContent
            className="pillars-grid"
            distance={70}
            direction="vertical"
            duration={0.8}
            ease="power3.out"
            blur={0}
            stagger={0.08}
            threshold={0.1}
          >
            <div className="pillar-card">
              <div className="pillar-icon">
                <Lock size={20} />
              </div>
              <ScrollReveal as="h3">On-Device Privacy</ScrollReveal>
              <p>
                Local Ollama models, local <code>data/kora.db</code> SQLite storage, and local audio processing mean zero cloud uploads and zero API keys.
              </p>
            </div>
            <div className="pillar-card">
              <div className="pillar-icon">
                <Layers size={20} />
              </div>
              <ScrollReveal as="h3">Built for Real Workflows</ScrollReveal>
              <p>
                Combine native Gemma 4 Vision and Thinking toggles with Hybrid RAG, sandboxed Live Canvas previews, MCP tools, and voice dictation.
              </p>
            </div>
            <div className="pillar-card">
              <div className="pillar-icon">
                <Sliders size={20} />
              </div>
              <ScrollReveal as="h3">Open &amp; Customizable</ScrollReveal>
              <p>
                MIT licensed and inspectable end to end—connect custom MCP v2 stdio/HTTP servers or fine-tune your own <code>kora:latest</code> LoRA model via MLX.
              </p>
            </div>
          </AnimatedContent>
        </div>
      </section>

      {/* Capability Deep-Dive Grid */}
      <section id="features" className="section-band">
        <div className="site-container">
          <div className="section-header">
            <span className="section-eyebrow">Capabilities</span>
            <ScrollReveal as="h2">
              Everything a local AI workspace should ship out of the box
            </ScrollReveal>
            <p>
              Designed around Gemini&apos;s calm clarity while keeping every layer—SQLite, embeddings, tools, and inference—under your control.
            </p>
          </div>

          <AnimatedContent
            className="capabilities-grid"
            distance={70}
            direction="vertical"
            duration={0.8}
            ease="power3.out"
            blur={0}
            stagger={0.08}
            threshold={0.1}
          >
            <article className="capability-card">
              <div className="capability-meta">
                <ImageIcon size={18} />
                <Sparkles size={18} />
              </div>
              <ScrollReveal as="h3">Offline Image Studio (mflux MLX)</ScrollReveal>
              <p>
                Generate and iteratively edit images locally with <code>flux2-klein-4b-mflux-q4</code>, inline <code>PromptBar</code> presets, SSE step progress, Before/After Compare slider, edit chains, and verified Ollama unload.
              </p>
            </article>

            <article className="capability-card">
              <div className="capability-meta">
                <Eye size={18} />
                <Brain size={18} />
              </div>
              <ScrollReveal as="h3">Gemma 4 Vision &amp; Fast / Think Mode</ScrollReveal>
              <p>
                Paste screenshots with <code>Cmd+V</code> or drag images straight into chat. Toggle between fast replies and full collapsible reasoning traces driven by Ollama&apos;s native <code>think</code> parameter.
              </p>
            </article>

            <article className="capability-card">
              <div className="capability-meta">
                <Database size={18} />
              </div>
              <ScrollReveal as="h3">SQLite Memory &amp; Hybrid RRF RAG</ScrollReveal>
              <p>
                Instant <code>Cmd+K</code> FTS5 search across conversations, persistent cross-chat Memory facts, and PDF/code RAG combining BM25 keyword rank with <code>sqlite-vec</code> cosine vectors.
              </p>
            </article>

            <article className="capability-card">
              <div className="capability-meta">
                <Code2 size={18} />
              </div>
              <ScrollReveal as="h3">Sandboxed Live Preview Canvas</ScrollReveal>
              <p>
                Preview HTML, bundled CSS/JS, and SVGs side-by-side inside <code>sandbox=&quot;allow-scripts allow-forms&quot;</code> without <code>allow-same-origin</code> and strict offline CSP isolation.
              </p>
            </article>

            <article className="capability-card">
              <div className="capability-meta">
                <Wrench size={18} />
                <Plug size={18} />
              </div>
              <ScrollReveal as="h3">Local Tool Calling &amp; MCP v2 Host</ScrollReveal>
              <p>
                Built-in restricted <code>mathjs</code> calculator, local clock, symlink-confined Notes reader, opt-in macOS Calendar/Reminders, and <code>@modelcontextprotocol/client</code> v2 servers.
              </p>
            </article>

            <article className="capability-card">
              <div className="capability-meta">
                <Mic size={18} />
                <Volume2 size={18} />
              </div>
              <ScrollReveal as="h3">Offline Dictation &amp; Dual TTS</ScrollReveal>
              <p>
                Resample microphone speech in-browser to 16 kHz mono WAV for <code>whisper-cli</code>, and read answers aloud with instant macOS <code>say</code> or local neural <code>Kokoro-82M</code>.
              </p>
            </article>

            <article className="capability-card">
              <div className="capability-meta">
                <Sparkles size={18} />
              </div>
              <ScrollReveal as="h3">Local MLX LoRA Fine-Tuning Loop</ScrollReveal>
              <p>
                Curate top answers via Thumbs Up into clean JSONL, export shuffled 90/10 <code>train</code>/<code>valid</code> splits, and train your personalized <code>kora:latest</code> adapter on Apple Silicon.
              </p>
            </article>
          </AnimatedContent>
        </div>
      </section>

      {/* Model Ecosystem Cards */}
      <section id="models" className="section-band">
        <div className="site-container">
          <div className="section-header">
            <span className="section-eyebrow">Model Ecosystem</span>
            <ScrollReveal as="h2">Tested local weights for Apple Silicon</ScrollReveal>
            <p>
              Run a single primary chat model alongside <code>nomic-embed-text</code> comfortably on a 16 GB Apple Silicon Mac—switch weights anytime without vendor lock-in.
            </p>
          </div>

          <AnimatedContent
            className="models-grid"
            distance={70}
            direction="vertical"
            duration={0.8}
            ease="power3.out"
            blur={0}
            stagger={0.08}
            threshold={0.1}
          >
            {MODEL_CARDS.map((model) => (
              <div key={model.tag} className="model-card">
                <div className="model-card-top">
                  <span className="model-badge">{model.badge}</span>
                  <span className="model-size">{model.size}</span>
                </div>
                <ScrollReveal as="h3" containerClassName="model-tag-title">
                  {model.tag}
                </ScrollReveal>
                <p className="model-card-desc">{model.highlight}</p>
                <div className="model-caps-row">
                  {model.capabilities.map((cap) => (
                    <span key={cap} className="model-cap-chip">
                      {cap}
                    </span>
                  ))}
                </div>
                <PullButton command={model.command} />
                <div className="model-card-foot">{model.note}</div>
              </div>
            ))}
          </AnimatedContent>
        </div>
      </section>

      {/* Quick Install Band */}
      <section className="section-band">
        <div className="site-container">
          <AnimatedContent
            distance={70}
            direction="vertical"
            duration={0.8}
            ease="power3.out"
            blur={0}
            threshold={0.1}
          >
          <div className="install-band">
            <div className="install-band-head">
              <div>
                <span className="section-eyebrow">Quick Start</span>
                <ScrollReveal as="h2">Up and running in two minutes</ScrollReveal>
              </div>
              <div className="install-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={installTab === 'dmg'}
                  className={`install-tab ${installTab === 'dmg' ? 'active' : ''}`}
                  onClick={() => setInstallTab('dmg')}
                >
                  Download .dmg
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={installTab === 'homebrew'}
                  className={`install-tab ${installTab === 'homebrew' ? 'active' : ''}`}
                  onClick={() => setInstallTab('homebrew')}
                >
                  Homebrew &amp; Models
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={installTab === 'mflux'}
                  className={`install-tab ${installTab === 'mflux' ? 'active' : ''}`}
                  onClick={() => setInstallTab('mflux')}
                >
                  Image Studio (mflux)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={installTab === 'source'}
                  className={`install-tab ${installTab === 'source' ? 'active' : ''}`}
                  onClick={() => setInstallTab('source')}
                >
                  Build from Source
                </button>
              </div>
            </div>

            {installTab === 'dmg' && (
              <div className="install-dmg-panel">
                <div className="install-dmg-bar">
                  <div className="install-dmg-actions">
                    <a
                      href={release.dmgUrl}
                      rel="noopener"
                      className="btn-primary"
                      onClick={() => notifyDownload('dmg')}
                    >
                      <Download size={15} />
                      <span>
                        Download {release.dmgName}
                        {release.dmgSizeLabel ? ` · ${release.dmgSizeLabel}` : ''}
                      </span>
                    </a>
                    <a
                      href={release.zipUrl}
                      rel="noopener"
                      className="btn-secondary"
                      onClick={() => notifyDownload('zip')}
                    >
                      <span>Download .zip</span>
                    </a>
                  </div>
                  <div className="install-dmg-meta-links">
                    <a href={release.checksumsUrl} rel="noopener">
                      SHA256SUMS.txt
                    </a>
                    <span aria-hidden="true">&middot;</span>
                    <Link to="/download">Release notes &amp; requirements</Link>
                  </div>
                </div>
                <CodeBlock
                  language="bash"
                  label="Verify & Clear macOS Quarantine after Dragging to /Applications"
                  code={`shasum -a 256 -c SHA256SUMS.txt --ignore-missing
xattr -cr /Applications/Kora.app
open /Applications/Kora.app`}
                />
              </div>
            )}

            {installTab === 'homebrew' && (
              <CodeBlock
                language="bash"
                label="Runtime Dependencies & Recommended Ollama Models"
                code={`brew install --cask ollama
brew install node whisper-cpp
ollama pull qwen2.5:7b
ollama pull gemma4:e4b
ollama pull nomic-embed-text`}
              />
            )}

            {installTab === 'mflux' && (
              <CodeBlock
                language="bash"
                label="Optional Offline Image Studio (Apple Silicon MLX)"
                code={`brew install uv
uv tool install --upgrade mflux
uv tool update-shell
source ~/.zshenv`}
              />
            )}

            {installTab === 'source' && (
              <CodeBlock
                language="bash"
                label="Clone, Typecheck & Compile Native WKWebView Bundle"
                code={`git clone https://github.com/AdityaSrivastava-07/kora.git
cd kora
npm install
npx tsc --noEmit
./scripts/build-mac-app.sh`}
              />
            )}
          </div>
          </AnimatedContent>
        </div>
      </section>

      {/* Architecture & Engineering Milestones */}
      <section className="section-band">
        <div className="site-container">
          <div className="section-header">
            <span className="section-eyebrow">Engineering Notes</span>
            <ScrollReveal as="h2">Built cleanly across macOS, Node.js, and SQLite</ScrollReveal>
          </div>

          <AnimatedContent
            className="milestones-grid"
            distance={70}
            direction="vertical"
            duration={0.8}
            ease="power3.out"
            blur={0}
            stagger={0.08}
            threshold={0.1}
          >
            {MILESTONE_CARDS.map((card) => (
              <Link key={card.title} to={card.to} className="milestone-card">
                <span className="milestone-date">{card.date}</span>
                <ScrollReveal as="h3">{card.title}</ScrollReveal>
                <p>{card.desc}</p>
                <span className="milestone-link">
                  <Terminal size={13} /> Read guide
                </span>
              </Link>
            ))}
          </AnimatedContent>
        </div>
      </section>
    </div>
  );
}
