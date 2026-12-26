import type { DocGuide } from './docsTypes';

export const DOC_GUIDES_PART1: DocGuide[] = [
  {
    slug: 'overview',
    title: 'Overview & Architecture',
    category: 'Getting Started',
    summary:
      'How Kora combines a native Swift WKWebView macOS shell, a local Node.js backend, SQLite WAL storage, and Ollama inference.',
    sections: [
      {
        id: 'what-is-kora',
        heading: 'What is Kora?',
        blocks: [
          {
            type: 'paragraph',
            text: 'Kora is a private, offline-first AI workbench for macOS built on top of local Ollama models. Instead of wrapping an Electron runtime or routing chats through remote clouds, Kora pairs a lightweight single-file Swift WKWebView executable with a local Node.js backend and SQLite storage.',
          },
          {
            type: 'callout',
            tone: 'info',
            title: 'Zero External APIs by Default',
            text: 'Every conversation turn, document embedding, image attachment, tool execution, and speech transcription runs locally on localhost. Optional local web search via SearXNG stays turned off unless you explicitly enable it.',
          },
        ],
      },
      {
        id: 'system-architecture',
        heading: 'System Architecture',
        blocks: [
          {
            type: 'paragraph',
            text: 'On launch, Kora.app checks if Ollama (http://localhost:11434) is alive, launches it quietly if needed, starts the bundled or workspace Node.js server on http://127.0.0.1:3001, and loads the React UI once HTTP 200 is confirmed.',
          },
          {
            type: 'code',
            language: 'text',
            label: 'Runtime Data Flow',
            code: `Kora.app (macos/KoraApp.swift · Swift WKWebView)
  └── spawns & connects to http://127.0.0.1:3001
        ├── Local Node.js Server (server/index.js)
        │     ├── Ollama Streaming Proxy & Agent Loop (http://localhost:11434)
        │     ├── Image Studio (server/imageGen.js · mflux v0.25+ MLX)
        │     ├── SQLite Store (data/kora.db · FTS5 + sqlite-vec + generated_images)
        │     ├── Hybrid RAG Pipeline (server/rag.js · nomic-embed-text)
        │     ├── Built-in Tools & MCP v2 Client (server/mcpManager.js)
        │     ├── Offline Voice Engine (whisper-cli + say / kokoro-js)
        │     └── LoRA Curation Store (data/training_data.jsonl)`,
          },
        ],
      },
      {
        id: 'repository-layout',
        heading: 'Repository Layout',
        blocks: [
          {
            type: 'table',
            headers: ['Directory / File', 'Responsibility'],
            rows: [
              ['macos/KoraApp.swift', 'Native NSWindow, menu bar, file panels, WKDownloadDelegate, and mic permissions'],
              ['server/index.js', 'Local HTTP server, Ollama proxy, static dist/ server, and REST API endpoints'],
              ['server/imageGen.js', 'Offline mflux Image Studio runner, Ollama /api/ps unload, SSE progress, process-group cancel, and optional Gemini BYOK'],
              ['server/db.js', 'SQLite WAL initialization, FTS5 triggers, sqlite-vec tables, generated_images lineage, settings, memories, MCP configs'],
              ['server/tools/ & mcpManager.js', 'Modular local tools (math, time, notes, macOS events, SearXNG) + MCP v2 client host'],
              ['server/voice.js', 'whisper.cpp transcription handler + dual macOS say / Kokoro-82M speech synthesizer'],
              ['src/', 'React + TypeScript frontend UI, Live Preview Canvas, and audio capture utilities'],
              ['scripts/', 'build-mac-app.sh, stop-kora.sh, and package-release.sh (.dmg / .zip builder)'],
              ['website/', 'Standalone Vite + React documentation and showcase site deployed to GitHub Pages'],
            ],
          },
        ],
      },
      {
        id: 'why-native-node-sqlite',
        heading: 'Why WKWebView + Node.js + SQLite?',
        blocks: [
          {
            type: 'list',
            items: [
              'Small footprint: compiling KoraApp.swift directly with swiftc avoids bundling Chromium inside the app.',
              'CORS-free Ollama streaming: Node.js proxies NDJSON streams from localhost:11434 and manages multi-round tool calls.',
              'Single-file durability: data/kora.db keeps chats, full-text FTS5 indexes, vector embeddings, memories, and settings cleanly on disk with safe VACUUM INTO snapshots.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'installation',
    title: 'Installation & Requirements',
    category: 'Getting Started',
    summary:
      'System prerequisites, pre-built release installation, macOS Gatekeeper clearing, and optional offline voice binaries.',
    sections: [
      {
        id: 'hardware-and-os',
        heading: 'Hardware & OS Requirements',
        blocks: [
          {
            type: 'table',
            headers: ['Component', 'Minimum', 'Recommended'],
            rows: [
              ['Operating System', 'macOS 12.0 Monterey+', 'macOS 14+ Sonoma / Sequoia'],
              ['Architecture', 'Apple Silicon (M1 / arm64)', 'Apple Silicon M2 / M3 / M4'],
              ['Unified Memory', '16 GB RAM (single ~4.7 GB–9.5 GB LLM)', '24 GB+ RAM (larger multimodal sessions)'],
              ['Free Disk Space', '8 GB (for base models & runtime)', '20–30 GB+ (Gemma 4 + Whisper + mflux cache)'],
              ['Required Runtimes', 'Ollama + Node.js 20+', 'Ollama latest + Node.js 24 + whisper-cpp + uv/mflux (optional Image Studio)'],
            ],
          },
        ],
      },
      {
        id: 'install-prerequisites',
        heading: 'Install Runtime Dependencies',
        blocks: [
          {
            type: 'paragraph',
            text: 'Kora.app orchestrates your local binaries rather than bundling gigabytes of language weights or Node runtimes inside the app archive. Make sure Node.js (20+) and Ollama are installed first.',
          },
          {
            type: 'code',
            language: 'bash',
            label: 'Install Prerequisites via Homebrew / Official Installers',
            code: `# 1. Install Ollama (or download from https://ollama.com/download)
brew install --cask ollama

# 2. Install Node.js 20+ (Kora detects Homebrew, /usr/local, nvm, fnm, and volta)
brew install node

# 3. Optional: Install whisper-cpp & base English model for offline voice dictation
brew install whisper-cpp
mkdir -p ~/.kora/models
curl -L -o ~/.kora/models/ggml-base.en.bin \\
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin`,
          },
        ],
      },
      {
        id: 'install-release',
        heading: 'Install Pre-Built Release & Clear Gatekeeper',
        blocks: [
          {
            type: 'list',
            ordered: true,
            items: [
              'Download Kora-v1.0.0-arm64.dmg (or the .zip archive) and SHA256SUMS.txt from GitHub Releases.',
              'Verify integrity using shasum, mount the DMG, and drag Kora.app into /Applications.',
              'Clear the macOS quarantine attribute before launching, since community builds are ad-hoc signed without an Apple Developer ID certificate.',
            ],
          },
          {
            type: 'code',
            language: 'bash',
            label: 'Verify Checksum & Clear Gatekeeper Quarantine',
            code: `# Verify downloaded DMG against SHA256SUMS.txt
shasum -a 256 -c SHA256SUMS.txt --ignore-missing

# Clear Gatekeeper quarantine after dragging Kora.app to /Applications
xattr -cr /Applications/Kora.app`,
          },
          {
            type: 'callout',
            tone: 'info',
            title: 'Runtime Data Location',
            text: 'Pre-built Kora.app releases store kora.db and uploaded RAG caches inside ~/.kora/data (or KORA_DATA_DIR), keeping your chats intact across app updates.',
          },
        ],
      },
    ],
  },
  {
    slug: 'models',
    title: 'Model Setup & Switching',
    category: 'Configuration',
    summary:
      'Pulling recommended Ollama models, understanding capability badges (Vision, Thinking, Tools), and tuning sampling defaults.',
    sections: [
      {
        id: 'pulling-models',
        heading: 'Pull Recommended Local Models',
        blocks: [
          {
            type: 'paragraph',
            text: 'Open Terminal and pull the models you want to use inside Kora. Embedding models (names containing embed or minilm) and cloud-proxied models (-cloud) are automatically filtered out of the chat dropdown so you only see runnable local chat weights.',
          },
          {
            type: 'code',
            language: 'bash',
            label: 'Pull Core Chat, Vision & Embedding Models',
            code: `# Primary fast text & tool-calling model (~4.7 GB)
ollama pull qwen2.5:7b

# Multimodal Vision + Native Thinking + Tools model (~9.5 GB)
ollama pull gemma4:e4b

# Required for offline PDF & Document Chat (Hybrid RAG, ~274 MB)
ollama pull nomic-embed-text`,
          },
        ],
      },
      {
        id: 'capability-badges',
        heading: 'Automatic Capability Detection',
        blocks: [
          {
            type: 'paragraph',
            text: 'On startup, Kora queries POST /api/show for each installed Ollama model and renders compact badges inside the top-left selector:',
          },
          {
            type: 'table',
            headers: ['Icon Badge', 'Metadata Checked', 'Unlocked Behavior'],
            rows: [
              ['Eye (Blue)', 'capabilities includes "vision" or vision family names (gemma4, llava, vl, etc.)', 'Accepts pasted/uploaded images and auto-prompts switching if a text-only model is active'],
              ['Brain (Purple)', 'capabilities includes "thinking" or non-[false] thinking.values', 'Enables the segmented Fast | Think toggle in the prompt pill'],
              ['Wrench (Green)', 'capabilities includes "tools"', 'Enables the prompt pill Tools popover and multi-round tool calling'],
            ],
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Custom kora:latest Fine-Tune',
            text: 'kora:latest (~4.7 GB) is not on Ollama Hub—it is built locally on your device from qwen2.5:7b + your curated dataset using the MLX Fine-Tuning guide and Modelfile.example.',
          },
        ],
      },
      {
        id: 'memory-and-sampling',
        heading: 'Sampling & 16 GB RAM Guidance',
        blocks: [
          {
            type: 'list',
            items: [
              'Default temperature is 0.7 (adjustable from 0.0 to 1.2 in Settings → General) and persists in data/kora.db.',
              'Auto-generated chat titles and background memory extraction always override thinking to false and exclude tools so background calls return in milliseconds.',
              'On 16 GB Apple Silicon machines, keep one primary LLM active at a time (either gemma4:e4b or qwen2.5:7b) alongside lightweight nomic-embed-text (768 dimensions).',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'core-features',
    title: 'Core Features Guide',
    category: 'Using Kora',
    summary:
      'Using Fast/Think mode, Vision attachments, SQLite Cross-Chat Memory & Search, Hybrid RAG citations, and the Sandboxed Live Preview Canvas.',
    sections: [
      {
        id: 'fast-and-think-mode',
        heading: 'Fast / Think Reasoning Mode',
        blocks: [
          {
            type: 'paragraph',
            text: 'When a thinking-capable model such as gemma4:e4b is selected, the Fast | Think toggle inside the floating prompt pill controls Ollama’s native think parameter.',
          },
          {
            type: 'list',
            items: [
              'Fast mode passes think: false (or the lowest level) for immediate concise answers.',
              'Think mode passes think: true (or medium for multi-level models) and streams reasoning tokens into an expandable "Thought for X s" accordion above the reply.',
              'Reasoning traces are persisted for reading only—they are excluded from follow-up /api/chat context and excluded from data/training_data.jsonl.',
            ],
          },
        ],
      },
      {
        id: 'vision-and-attachments',
        heading: 'Vision Input & Local Storage',
        blocks: [
          {
            type: 'paragraph',
            text: 'Attach PNG, JPG, or WebP files via the + button, drag-and-drop onto the workspace, or paste screenshots directly with Cmd+V. Images are stored on disk under .kora-rag/images/ (never multi-MB base64 blobs in SQLite) and Data URI prefixes are stripped before sending raw Base64 to Ollama.',
          },
        ],
      },
      {
        id: 'memory-and-rag',
        heading: 'SQLite Memory, Search & Hybrid RAG',
        blocks: [
          {
            type: 'list',
            items: [
              'Instant Sidebar Search (Cmd+K): Queries SQLite FTS5 external-content tables (chats_fts + messages_fts) with double-quoted token sanitization so punctuation like C++ or err-404 never throws FTS syntax errors.',
              'Cross-Chat Memory: Settings → Memory manages categorized facts (project, stack, preference, general), injecting up to ~1,500 chars of enabled facts into system context.',
              'Hybrid RAG (FTS5 + sqlite-vec + RRF): Attached PDFs, Markdown, CSV, JSON, and code files are split into ~800-char chunks (150-char overlap), indexed with nomic-embed-text (search_document: / search_query:), and ranked via Reciprocal Rank Fusion: (1/(60 + ftsRank)) + (1/(60 + vecRank)).',
            ],
          },
        ],
      },
      {
        id: 'live-preview-canvas',
        heading: 'Sandboxed Live Preview Canvas',
        blocks: [
          {
            type: 'paragraph',
            text: 'Click Preview beside Copy on any html, svg, xml (with <svg>), css, or js code block to open the resizable split-screen Canvas. Sibling css and js blocks in the same reply bundle automatically into the HTML preview.',
          },
          {
            type: 'list',
            items: [
              'Includes Live Preview | Code view toggle, line-numbered live editor (300 ms debounce, non-mutating to SQLite), Desktop / 390px Mobile frame toggle, SVG Light/Dark/Checkerboard backdrops, Console drawer, and Blob Download (wired to NSSavePanel in Kora.app).',
              'Streaming code blocks open in Code view while incomplete and switch smoothly to Live Preview once the closing backtick fence arrives.',
            ],
          },
        ],
      },
    ],
  },
];
