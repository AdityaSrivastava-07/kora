# Security Policy

## Local-First Security Model

Kora is architected to keep prompts, documents, embeddings, tool invocations, and audio processing local to the user's device:

- **Zero External Telemetry:** Kora makes no analytics, crash-reporting, or external inference API calls by default.
- **Sandboxed Live Preview Canvas:** HTML/CSS/JS previews run in an opaque-origin `<iframe sandbox="allow-scripts allow-forms">` (strictly omitting `allow-same-origin`) with an injected offline `<meta http-equiv="Content-Security-Policy">` blocking remote fetches and scripts.
- **Path & Subprocess Safety:** Local Notes access, Image Studio routes (`/api/images/file/:id`, `DELETE /api/images/:id`), and HF Hub cache cleanup (`DELETE /api/images/cache/incomplete`, `DELETE /api/images/cache/:repoKey`) verify canonical paths via `fs.realpathSync` to reject `../` traversal and symlink escapes. All OS helpers (`osascript`, `whisper-cli`, `say`, `ollama`, `/usr/bin/ditto`, `/usr/bin/unzip`) and `mflux` binaries use `child_process.execFile` / `spawn` argument arrays without shell interpolation.
- **Image Studio Storage & Privacy:** Generated images live strictly under `KORA_DATA_DIR/images/` (`data/images/` by default). Prompts are passed to `mflux` via temporary `--prompt-file` files (removed after exit), `--no-exif` defaults to `true`, and raw `mflux` CLI output for debugging is written locally to `~/.kora/logs/image-studio-last.log` (with temp-dir fallback). Cache deletions return `409` while an `mflux` job is active.
- **Opt-In Update Checks:** `autoCheckUpdates` defaults to `false`, so Kora makes zero GitHub API requests on fresh installs unless explicitly enabled or manually triggered by the user.
- **Portable Backup & Restore Safety:** Full `.zip` exports strip `geminiApiKey` from the snapshot copy by default (`includeSecrets: false`), leaving the live `kora.db` untouched. Restore rejects zip-slip paths (`..`, leading `/`), checks `SQLite format 3\0` magic bytes before swapping, and snapshots the existing `KORA_DATA_DIR` to `.bak-<timestamp>` first.
- **Ollama Pull Input Validation:** `POST /api/system/pull-ollama` restricts model names to `/^[a-zA-Z0-9._:/-]+$/` and rejects leading hyphens or `..` sequences.
- **FTS5 Sanitization:** Search terms are tokenized and double-quoted before hitting SQLite FTS5 `MATCH`.
- **Restricted Math Evaluator:** `calculate` disables `mathjs` `import`, `createUnit`, `reviver`, `evaluate`, `parse`, `simplify`, `derivative`, and `resolve`.

## Known Scope & Limitations

- **Ad-Hoc macOS Code Signing:** Release binaries are ad-hoc signed (`codesign --force --deep --sign -`), so first launch requires clearing Gatekeeper quarantine (`xattr -cr /Applications/Kora.app`).
- **Optional Local Web Search (SearXNG):** Disabled by default (`OFF`). When manually enabled by the user, the `web_search` tool queries the configured SearXNG base URL.
- **Optional Kokoro-82M Weight Download:** The zero-download macOS `say` TTS engine works completely offline immediately. Choosing Kokoro-82M fetches ~82M model weights from Hugging Face on initial warm-up, then runs offline locally.
- **Optional Gemini Nano Banana 3 BYOK (`gemini-nano-banana-3`):** Strictly disabled by default (`local-mflux` is active). When explicitly enabled by the user, prompts and attached reference images are sent to Google's Generative Language API using the user's API key, which is stored write-only inside `data/kora.db` and never echoed in settings reads.
- **MCP Servers:** User-configured `stdio` or `http` MCP servers execute local processes or contact user-specified endpoints; use Kora's **Ask before running** toggle for sensitive or mutating tools.

## Reporting a Vulnerability

Please do **not** open public GitHub Issues for security vulnerabilities (such as sandbox escapes, path traversal, injection bugs, or privilege issues).

Report vulnerabilities privately through **GitHub Security Advisories**:
1. Visit `https://github.com/AdityaSrivastava-07/kora/security/advisories/new`.
2. Include reproduction steps, affected component/file, and impact assessment.

Reports are reviewed promptly and patched before public disclosure.
