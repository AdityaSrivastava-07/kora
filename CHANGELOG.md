# Changelog

All notable changes to Kora will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.0] - 2027-01-01

> Note: `v1.2.0` is the first official GitHub Release published since `v1.0.0` and bundles both the `v1.1.0` Image Studio changes and all `v1.2.0` onboarding, reliability, and portability additions below.

### Added
- **First-Run Setup Wizard (`server/system.js`, `src/components/SetupWizard.tsx`):** Checks Apple Silicon hardware, unified memory tier, and free disk space (`< 15 GB` warning), detects Ollama / `whisper.cpp` / `mflux` across `$PATH`, `~/.local/bin`, `/opt/homebrew/bin`, and `/usr/local/bin`, streams one-click `gemma4:e4b` pulls with Cancel and model-name regex guard, auto-enables Small Text Encoder + Small VAE Decoder on `<= 18 GB` Macs, and re-opens anytime from **Settings → General → Run Setup Wizard**.
- **Image Studio Model Cache Manager (`server/imageGen.js`, `SettingsModal.tsx`):** Inspects `HF_HUB_CACHE` / `HF_HOME/hub`, surfaces `*.incomplete` shards, provides `realpathSync`-confined **Clear Incomplete Shards** and per-repo deletion (`409` while generating), adds **Copy Log Path** (`~/.kora/logs/image-studio-last.log`), and introduces the `imageDisableHfXet` (`HF_HUB_DISABLE_XET=1`, default `false`) toggle with an inline Xet-error hint button in `GeneratedImageCard.tsx` / `ChatThread.tsx`.
- **Opt-In In-App Update Checker (`server/updates.js`, `src/components/UpdateModal.tsx`, `Sidebar.tsx`):** Adds `autoCheckUpdates` (default `false`), 6-hour in-memory TTL caching, strict SemVer comparison against GitHub Releases latest, 5 s timeout, offline-safe degradation, direct `.dmg` / `.zip` / `SHA256SUMS.txt` links, and a copyable `shasum -a 256` verification command.
- **Portable Backup & Chat Markdown Export (`server/backup.js`):** Adds Obsidian/Notion-ready conversation `.md` export (YAML frontmatter, fenced code blocks, RAG citations, image prompts) and full `.zip` backup/restore (`wal_checkpoint(PASSIVE)` + `VACUUM INTO`, `/usr/bin/ditto` archive, `geminiApiKey` stripped by default unless `includeSecrets: true`, zip-slip and SQLite magic-byte checks, and `.bak-<timestamp>` snapshot before restore).

### Security / Privacy
- Strict offline default (`autoCheckUpdates: false`), model-name regex validation on Ollama pull, `realpathSync` confinement on HF cache deletions, secrets stripped from backup exports by default, and zip-slip / SQLite magic-byte validation on backup imports.

## [1.1.0] - 2026-12-21

### Added
- **Image Studio (`mflux` Offline MLX + Multi-Turn Editing):** Offline-first Apple Silicon image generation and multi-turn instruction editing via `mflux` `v0.25+`, invoking `mflux-generate-flux2` / `mflux-generate-flux2-edit` with `--model mflux-community/flux2-klein-4b-mflux-q4 --base-model flux2-klein-4b`. Also supports `z-image-turbo` (text-to-image), `flux3-image-klein` (24 GB+ RAM), and custom HuggingFace repos via `--base-model`.
- **Inline Image Mode Pill (`PromptBar.tsx`):** Aspect Ratio (`1:1`, `16:9`, `9:16`, `4:3`, `3:4`), Quality presets (`Draft`, `Balanced`, `Sharp`), Steps/Seed popover, **Enhance** prompt refinement toggle, **Low-RAM** toggle, and automatic **Edit** mode when attaching or pasting reference images.
- **Generated Image Card (`GeneratedImageCard.tsx`):** Clean SSE progress stages (`Downloading model weights...`, `Loading model into GPU memory...`, `Generating step X / Y...`), live 1 s elapsed timer (`startedAt`), Cancel button, lightbox preview, Edit, Variation, draggable Before/After Compare slider, Inspect metadata, Copy Prompt, Download PNG, *Ask Vision* handoff, and edit chain lineage (`/api/images/chain/:id`).
- **Gallery & Settings (`ImagesGalleryView.tsx`, `SettingsModal.tsx`):** Dedicated sidebar **Images** gallery with search and deletion, plus an **Image Studio** tab in Settings featuring separate **Small Text Encoder** (`--small-text-encoder`) and **Small VAE Decoder** (`--small-decoder`) switches (both default `true`).
- **SQLite Schema & Debug Logging (`server/db.js`, `server/imageGen.js`):** Added `generated_images` table, `idx_generated_images_created` and `idx_generated_images_parent` indexes, CRUD/chain helpers, and debug log streaming to `~/.kora/logs/image-studio-last.log` (with temp-dir fallback).
- **Optional Gemini Nano Banana 3 BYOK (`gemini-nano-banana-3`):** Strictly disabled by default (`imageProvider: 'local-mflux'`). When enabled by the user, the API key is stored write-only in `data/kora.db` and never echoed in settings payloads.
- **Directional Light/Dark Pulse (`toggleThemeWithPulse.ts`):** View Transitions API radial/directional pulse transition across both `Kora.app` (`src/`) and `website/`.
- **Docs Website Upgrades (`website/`):** Monochrome `IntroLoader`, pinned floating `<PillNav />` with full-bleed circular `K` mark (hover spin + click reload to `#/` replaying `IntroLoader`), and direct download toast helper.

### Changed
- **Verified Ollama Unload:** Before spawning `mflux`, Kora issues `POST /api/generate` (`keep_alive: 0`) and polls `GET /api/ps` (up to 6 s) with an `ollama stop <model>` fallback to free unified memory on 16 GB Macs.
- **Small Encoder / Decoder Defaults:** Defaulted `imageSmallTextEncoder` and `imageSmallDecoder` to `true` to cut download and memory footprint on 16 GB Apple Silicon Macs.
- **Finder-Safe `mflux` Discovery:** Binary lookup searches `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, and `$PATH`, finding `uv tool` installs even under stripped Finder `PATH` environments.
- **Primary Documentation URL:** Switched canonical docs link to `https://kora-mac.vercel.app` with GitHub Pages (`https://adityasrivastava-07.github.io/kora/`) as secondary mirror.

### Fixed
- **Clean Progress & Error Extraction:** Filtered noisy `huggingface_hub` `WARNING:` / `HF_TOKEN` notices and raw `\r` `tqdm` progress bars from UI status/error messages (`isNoisyHfWarningLine`, `classifyMfluxProgressLine`, `extractMfluxError`).
- **Process-Group Cancellation & Graceful Shutdown:** Spawned `mflux` with `detached: true` and switched `cancelActiveJob` to POSIX process-group termination (`-child.pid`: `SIGTERM` → 1500 ms → `SIGKILL`), wired into `shutdownGracefully` in `server/index.js`.
- **Docs Navigation & Theme Transition Guards:** Pinned `<PillNav />` (`fixed top-0`, `z-40`, `scroll-padding-top: 84px`), full-bleed circular logo crop, and `theme-pulse-switching` View Transition snapshot guard.

### Security / Privacy
- **Local-First Image Handling:** Passed prompts via temporary `--prompt-file` files (cleaned up in `finally`), defaulted `--no-exif` to `true`, invoked `mflux` with `spawn` argument arrays (zero shell interpolation), enforced `fs.realpathSync` confinement (`resolveConfinedImagePath`) on `/api/images/file/:id` and `DELETE /api/images/:id`, enforced a `409` single-job lock, and kept cloud providers strictly disabled by default.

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
