# Changelog

All notable changes to Kora will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-19

### Added
- **Native macOS Application (`Kora.app`):** Single-file Swift `WKWebView` desktop shell (`macos/KoraApp.swift`) with dark `#131314` launch surface, native menu bar (`Edit`, `View`, `Window`), native file upload panels, `WKDownloadDelegate` save sheets, microphone permission handler, and auto-launching Ollama + Node.js backend.
- **Local AI Workbench UI:** Gemini-inspired dark/light interface with collapsible sidebar, streaming NDJSON responses, model capability badges (Vision, Thinking, Tools), inline Edit & Resend branching, Regenerate, Copy, and custom SVG `KoraLogo` Layer Wave animation.
- **Fast / Think Reasoning Mode:** Automatic Ollama `/api/show` detection for thinking-capable models with segmented `Fast | Think` toggle, live elapsed timer, and collapsible *Thought for X s* trace accordions excluded from follow-up turns and LoRA exports.
- **Vision Input:** Drag-and-drop, file attachment, and `Cmd+V` clipboard screenshot pasting with Data URI prefix stripping and automatic vision-model switching prompts.
- **SQLite Persistence, Memory & Search (`data/kora.db`):** WAL-mode SQLite backend via `better-sqlite3`, FTS5 full-chat search (`Cmd+K`), persistent cross-chat Memory manager with quiet background extraction, and `VACUUM INTO` backups.
- **Hybrid RAG (FTS5 + `sqlite-vec` + RRF):** Local document chunking and indexing for PDF, Markdown, text, CSV, JSON, and code files using `nomic-embed-text` embeddings and Reciprocal Rank Fusion citations.
- **Sandboxed Live Preview Canvas:** Resizable split-screen preview panel for HTML/CSS/JS bundling, SVG with Light/Dark/Checkerboard backdrops, live non-mutating Code editing, Console drawer, Desktop/Mobile viewports, and Blob downloads isolated under `sandbox="allow-scripts allow-forms"` and strict offline CSP.
- **Tool Calling & MCP v2 Host:** Built-in `calculate` (restricted `mathjs`), `get_current_datetime`, allowlisted `search_notes`/`read_note`, opt-in macOS Calendar & Reminders helpers, opt-in local SearXNG web search, and `@modelcontextprotocol/client` v2 `stdio`/`http` MCP server management with interactive **Ask before running** approvals.
- **Offline Voice (STT + Dual TTS):** Client-side 16 kHz mono WAV capture transcribed via local `whisper-cli` (`whisper.cpp`), paired with macOS `say` and optional lazy-loaded `Kokoro-82M` TTS + Speak button on every reply.
- **LoRA Dataset Curation:** Passive Thumbs Up collection into `data/training_data.jsonl` and shuffled 90/10 `train.jsonl` / `valid.jsonl` export ready for `mlx-lm`.
- **Open-Source Release & Docs Portal:** GitHub Actions CI & Pages deployment workflows, `.dmg`/`.zip` release packager, and standalone `website/` documentation portal.
