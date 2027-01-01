# Contributing to Kora

Thank you for helping improve Kora! Kora is designed around three core principles: **100% local privacy**, **clean low-overhead architecture**, and **minimalist desktop polish**.

## Development Setup

### Prerequisites
- macOS on Apple Silicon (recommended for native `Kora.app`, Apple Events tools, `say`, and MLX workflows)
- Node.js 20+ (CI tests on Node 24) and npm
- [Ollama](https://ollama.com/) running locally (`ollama pull qwen2.5:7b` and `ollama pull nomic-embed-text`)
- Xcode Command Line Tools (`xcode-select --install`) for compiling `macos/KoraApp.swift`

### Running Locally
```bash
git clone https://github.com/AdityaSrivastava-07/kora.git
cd kora
npm install
npm run dev
```

This starts the backend proxy on `http://localhost:3001` and the Vite dev server on `http://localhost:5173`.

To build the standalone documentation website in `website/`:
```bash
cd website
npm install
npm run build
```

## Project Structure

- `macos/` — Single-file Swift `WKWebView` native macOS wrapper (`KoraApp.swift`)
- `server/` — Local Node.js HTTP proxy, SQLite (`data/kora.db`), Hybrid RAG, Image Studio (`imageGen.js`), Setup Wizard (`system.js`), Update Checker (`updates.js`), Portable Backups (`backup.js`), Tool Registry (`server/tools/`), MCP v2 host (`mcpManager.js`), Agent loop (`agentLoop.js`), and Offline Voice (`voice.js`)
- `src/` — React + TypeScript frontend, hooks, and CSS theme tokens
- `scripts/` — macOS app builder (`build-mac-app.sh`), server stopper (`stop-kora.sh`), and DMG packager (`package-release.sh`)
- `website/` — Standalone Vite + React static showcase & GitHub Pages documentation site

## Pull Request Workflow

1. Fork the repository and create a feature branch from `main`.
2. Keep commits concise and use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`).
3. Verify your changes before opening a PR:
   - Run `node --check server/index.js server/db.js server/imageGen.js server/system.js server/updates.js server/backup.js` (and any other modified files in `server/`).
   - Run `npx tsc --noEmit` and `npm run build` at the root.
   - If touching `macos/`, `scripts/`, or runtime behavior, run `./scripts/build-mac-app.sh` and launch `/Applications/Kora.app` to smoke-test window lifecycle, file pickers, Image Studio, and server startup.
   - If touching `website/`, run `cd website && npx tsc --noEmit && npm run build`.
4. Confirm zero personal runtime files (`data/*.db`, `data/images/`, `data/training_data.jsonl`, `.kora-rag/`, `.env`, `~/.kora/logs/`) are included in your diff.
5. **For new releases:** Bump versions in `package.json`, `website/package.json`, `scripts/build-mac-app.sh` (`CFBundleVersion` / `CFBundleShortVersionString`), `scripts/package-release.sh` (`VERSION`), `CHANGELOG.md`, and keep the fallback constants in `website/src/config/release.ts` in sync with the new tag and filenames (`Kora-v<version>-arm64.dmg` / `.zip`).
