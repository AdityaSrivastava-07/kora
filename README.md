<div align="center">
  <img src="public/kora-logo.svg" alt="Kora AI Logo" width="108" height="108" />
  <h1>Kora</h1>
  <p><strong>Private, offline-first AI workbench for macOS</strong></p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-181A1E?style=flat-square&labelColor=0B0C0E" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Platform-macOS%20Apple%20Silicon-181A1E?style=flat-square&labelColor=0B0C0E" alt="Platform: macOS Apple Silicon" />
    <img src="https://img.shields.io/badge/Local%20Engine-Ollama-181A1E?style=flat-square&labelColor=0B0C0E" alt="Local Engine: Ollama" />
    <a href="https://github.com/AdityaSrivastava-07/kora/releases/latest"><img src="https://img.shields.io/badge/Release-v1.2.0-181A1E?style=flat-square&labelColor=0B0C0E" alt="Release: v1.2.0" /></a>
  </p>

  <p>
    <a href="https://kora-mac.vercel.app">Website & Docs</a> &middot;
    <a href="https://adityasrivastava-07.github.io/kora/">GitHub Pages Mirror</a> &middot;
    <a href="https://github.com/AdityaSrivastava-07/kora/releases/latest">Download v1.2.0</a> &middot;
    <a href="#quick-start">Quick Start</a> &middot;
    <a href="#architecture">Architecture</a>
  </p>
</div>

---

> **What's New in `v1.2.0` (Jan 1, 2027):** First official GitHub Release since `v1.0.0` (bundling `v1.1.0` **Image Studio** + `v1.2.0` **Onboarding, Reliability & Portability**): guided first-run **Setup Wizard** with streaming `gemma4:e4b` pull, **Image Studio Model Cache Manager** + `HF_HUB_DISABLE_XET=1` stability toggle, opt-in **In-App Update Checker** (`autoCheckUpdates: false` default), and **Portable `.zip` Backups** (secrets stripped by default) & **Markdown Chat Export**.

Kora is a native macOS `WKWebView` desktop AI app backed by a local Node.js proxy, `data/kora.db` (SQLite + FTS5 + `sqlite-vec`), and your local Ollama server. All chats, embeddings, documents, image generation, voice dictation, and tool executions run locally on your device with zero API keys or cloud accounts.

## Core Capabilities

- **Native macOS Desktop App (`Kora.app`):** Single-file Swift `WKWebView` shell (`macos/KoraApp.swift`) with Dock identity, menu shortcuts (`Cmd+C/V/R/W/Q`), file pickers, native `NSSavePanel` downloads, and automatic Ollama + local proxy orchestration.
- **Fast / Think Reasoning Toggle:** Automatically inspects Ollama `/api/show` capabilities to enable a `Fast | Think` toggle with live elapsed timer and collapsible *Thought for X s* traces (kept separate from conversation history and LoRA exports).
- **Multimodal Vision:** Drag-and-drop, attach, or paste (`Cmd+V`) screenshots directly into chat; automatically strips Data URI prefixes for Ollama's `/api/chat` `images` payload and detects vision-capable models (`gemma4:e4b`).
- **SQLite Persistence, Memory & Search (`data/kora.db`):** Single-file SQLite WAL database storing threads, settings, cross-chat `memories`, FTS5 instant `Cmd+K` search (sanitized against syntax injection), and `VACUUM INTO` backups.
- **Hybrid RAG (FTS5 + `sqlite-vec` + RRF):** Drop PDFs, Markdown, CSV, JSON, or source files for local chunking (~800 chars, 150 overlap) and Reciprocal Rank Fusion over BM25 keyword search + 768-dim `nomic-embed-text` cosine vectors.
- **Sandboxed Live Preview Canvas:** Split-screen Gemini Canvas–style previewer for HTML, bundled CSS/JS, SVG (with Light/Dark/Checkerboard backdrops), CSS, and JS—isolated inside `sandbox="allow-scripts allow-forms"` (no `allow-same-origin`) with a strict offline `<meta http-equiv="Content-Security-Policy">` and message-verified Console drawer.
- **Local Tool Calling & MCP v2 Host:** Offline math (`mathjs` restricted evaluator), local date/time, symlink-confined notes search/read (`fs.realpathSync`), read-only macOS Calendar/Reminders via `execFile('osascript')`, optional local SearXNG search (OFF by default), and local `stdio` / `http` MCP servers via `@modelcontextprotocol/client`.
- **Offline Voice (STT + Dual-Engine TTS):** In-browser 16 kHz mono WAV capture transcribed via `whisper-cli` (`whisper.cpp`), paired with zero-download macOS `say` TTS or optional lazy-loaded `Kokoro-82M`.
- **Image Studio (`mflux` MLX + Multi-Turn Editing):** Offline Apple Silicon image generation & iterative editing via `mflux` `v0.25+` (`flux2-klein-4b-mflux-q4` default with `--small-text-encoder` and `--small-decoder` ON by default, verified Ollama `GET /api/ps` unload, `409` single-job guard, process-group cancel, draggable Before/After compare slider, edit chain lineage, **Images** gallery, and optional disabled-by-default Gemini Nano Banana 3 BYOK).
- **Local LoRA Training Data Curation:** One-click Thumbs Up saves clean `{"messages": [...]}` rows to `data/training_data.jsonl` and exports shuffled `train.jsonl` / `valid.jsonl` splits ready for `mlx-lm`.

## Architecture

```mermaid
flowchart LR
  UI["Kora.app (Swift WKWebView)\nmacOS Desktop Shell + React UI"] <-->|HTTP / NDJSON / SSE| API["Local Node.js Proxy (:3001)\nserver/index.js"]
  API <-->|REST / Streaming| OLLAMA["Local Ollama (:11434)\ngemma4, qwen2.5, nomic-embed-text"]
  API <--> DB["SQLite data/kora.db\nWAL + FTS5 + sqlite-vec + generated_images"]
  API <--> TOOLS["Built-in Tools & MCP v2\nmathjs, Notes, Apple Events, MCP stdio/http"]
  API <--> VOICE["Offline Voice\nwhisper-cli + say / kokoro-js"]
  API <--> MFLUX["Image Studio (MLX)\nserver/imageGen.js · mflux v0.25+"]
```

## Recommended Local Models

| Model Tag | Approximate Size | Purpose in Kora | How to Get |
| --- | --- | --- | --- |
| `kora:latest` | ~4.7 GB | Fine-tuned Kora identity & concise style (built from `qwen2.5:7b`) | Built locally via [Modelfile.example](./Modelfile.example) & Fine-Tuning Guide |
| `gemma4:e4b` | ~9.5 GB | Primary multimodal vision + native `Fast / Think` + tool calling | `ollama pull gemma4:e4b` |
| `qwen2.5:7b` | ~4.7 GB | Fast text generation & tool calling | `ollama pull qwen2.5:7b` |
| `nomic-embed-text` | ~274 MB | Offline 768-dim document embeddings for Hybrid RAG | `ollama pull nomic-embed-text` |

### Image Generation Models

| Model | Backend | Capabilities | Memory Notes |
| --- | --- | --- | --- |
| `mflux-community/flux2-klein-4b-mflux-q4` (`--base-model flux2-klein-4b`) | Local MLX (`mflux`) | Generate + Multi-turn Edit (default) | 16 GB friendly with `--small-text-encoder` & `--small-decoder` (both ON by default), 4 steps, `--guidance 1.0`, `--low-ram` |
| `z-image-turbo` | Local MLX (`mflux`) | Fast Text-to-Image (no edit) | 6B turbo model (9 default steps); supports `--small-text-encoder` |
| `flux3-image-klein` | Local MLX (`mflux`) | Generate + Multi-turn Edit | 16 default steps; requires **24 GB+ RAM** |
| `gemini-nano-banana-3` | Optional BYOK Cloud | Generate + Edit | **Disabled by default.** Paid Google AI Studio key stored write-only in `data/kora.db` |

> **Hardware guidance:** On `16 GB` Apple Silicon Macs, run one primary chat model (`gemma4:e4b` or `qwen2.5:7b`) at a time alongside `nomic-embed-text`. Kora automatically unloads Ollama models (`POST /api/generate` with `keep_alive: 0` + `GET /api/ps` verification) before spawning `mflux`.

## Quick Start

### Option A: Pre-Built macOS Release

**Prerequisites on your Mac:** [Ollama](https://ollama.com/download) and [Node.js 20+](https://nodejs.org/) (plus optional `brew install whisper-cpp` for offline dictation).

1. Download **`Kora-v1.2.0-arm64.dmg`** (or `.zip`) and **`SHA256SUMS.txt`** from the [Latest Release](https://github.com/AdityaSrivastava-07/kora/releases/latest).
2. Verify the download checksum:
   ```bash
   shasum -a 256 -c SHA256SUMS.txt --ignore-missing
   ```
3. Drag **`Kora.app`** into **`/Applications`**.
4. Because open-source builds are ad-hoc signed without an Apple Developer notarization certificate, clear the macOS Gatekeeper quarantine flag before opening:
   ```bash
   xattr -cr /Applications/Kora.app
   ```
5. Pull the recommended models and launch **Kora**:
   ```bash
   ollama pull qwen2.5:7b
   ollama pull nomic-embed-text
   # Optional for Vision + Thinking mode:
   ollama pull gemma4:e4b
   ```

### Optional Image Studio Setup (`mflux`)

```bash
brew install uv
uv tool install --upgrade mflux
uv tool update-shell
source ~/.zshenv
```

`Kora.app` searches `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, and `$PATH` automatically — even when launched from Finder or Spotlight.

### Option B: Build from Source

```bash
git clone https://github.com/AdityaSrivastava-07/kora.git
cd kora
npm install
npx tsc --noEmit
./scripts/build-mac-app.sh
```

Or run the web app in hot-reload development mode:

```bash
npm run dev
```

## Security & Privacy Highlights

- **Offline by Default:** Zero telemetry, zero external API keys, and Web Search (SearXNG) stays strictly disabled unless explicitly enabled.
- **Locked Artifact Sandbox:** Live HTML/CSS/JS previews execute with `sandbox="allow-scripts allow-forms"` (never `allow-same-origin`) plus an injected `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; ...">` blocking outbound requests.
- **Hardened File & Subprocess Handling:** Local Notes access checks canonical paths with `fs.realpathSync` to block `../` and symlink escapes; OS integrations use `execFile` without shell interpolation; FTS5 queries sanitize special operators before `MATCH`.

## Roadmap

- **Shipped (`v1.2.0`):** First-run Setup Wizard, Image Studio Model Cache Manager + `HF_HUB_DISABLE_XET=1` toggle, opt-in In-App Update Checker, and portable `.zip` backups & Markdown chat export
- **Shipped (`v1.1.0`):** Offline Image Studio (`mflux` MLX generation, multi-turn editing, Before/After compare slider, **Images** gallery, verified Ollama unload, and directional Light/Dark pulse transition)
- Custom per-workspace MCP preset profiles
- Optional automated notarized release pipeline
- Expanded audio/voice VAD streaming support

## Documentation & Community

- [Website & Documentation](https://kora-mac.vercel.app) ([GitHub Pages Mirror](https://adityasrivastava-07.github.io/kora/))
- [Contributing Guide](./CONTRIBUTING.md)
- [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Security Policy](./SECURITY.md)
- [Changelog](./CHANGELOG.md)

## License

MIT License — Copyright (c) 2026 Aditya Srivastava. See [LICENSE](./LICENSE).
