import type { DocGuide } from './docsTypes';

export const DOC_GUIDES_PART2: DocGuide[] = [
  {
    slug: 'tools-and-mcp',
    title: 'Tools, MCP v2 & Web Search',
    category: 'Extensions',
    summary:
      'Configuring built-in local tools, macOS Calendar/Reminders permissions, MCP v2 stdio/HTTP servers, and optional SearXNG web search.',
    sections: [
      {
        id: 'builtin-tools',
        heading: 'Built-In Local Tool Registry',
        blocks: [
          {
            type: 'paragraph',
            text: 'All tools execute asynchronously inside the local Node.js process with a 15-second timeout and 8,000-character output cap. Every tool toggle is stored in data/kora.db.',
          },
          {
            type: 'table',
            headers: ['Tool', 'Default State', 'Security & Guardrails'],
            rows: [
              ['calculate (mathjs)', 'ON', 'Restricted mathjs parser overriding import, createUnit, reviver, evaluate, parse, simplify, derivative, and resolve; max 200 chars'],
              ['get_current_datetime', 'ON', 'Returns device local date, time, weekday, ISO timestamp, and timezone'],
              ['search_notes & read_note', 'OFF (until folder set)', 'Read-only (.md, .txt, .csv, .json); fs.realpathSync containment blocks ../ traversal and symlink escapes'],
              ['get_calendar_events & get_reminders', 'OFF', 'Read-only JXA via child_process.execFile("osascript", ["-l", "JavaScript", "-e", ...])—no shell interpolation'],
              ['web_search (SearXNG)', 'OFF', 'Hard offline guard refuses HTTP calls unless explicitly enabled; top 5 results from local SearXNG'],
            ],
          },
        ],
      },
      {
        id: 'mcp-v2-servers',
        heading: 'Connecting MCP v2 Servers',
        blocks: [
          {
            type: 'paragraph',
            text: 'Kora embeds the @modelcontextprotocol/client v2 SDK (server/mcpManager.js) supporting both local stdio subprocesses and Streamable HTTP endpoints. Discovered tools are namespaced as mcp__<serverId>__<toolName> to prevent name collisions.',
          },
          {
            type: 'code',
            language: 'text',
            label: 'Example Stdio MCP Server Config (Settings → Tools & MCP)',
            code: `Name:      Local Filesystem
Transport: stdio (local process)
Command:   npx
Arguments: -y @modelcontextprotocol/server-filesystem /path/to/allowed/folder
Ask:       Enabled (prompts Allow / Deny inline before tool execution)`,
          },
        ],
      },
      {
        id: 'macos-tcc-and-searxng',
        heading: 'Calendar Permissions & Optional SearXNG',
        blocks: [
          {
            type: 'list',
            items: [
              'macOS Calendar & Reminders: Kora.app includes NSAppleEventsUsageDescription, NSCalendarsFullAccessUsageDescription, and NSRemindersFullAccessUsageDescription in Info.plist. Open Settings → Tools & MCP and click Test Permissions to trigger macOS consent once.',
              'Optional Web Search: Kora stays offline by default. To enable local web search, point Kora at your self-hosted SearXNG URL (default http://localhost:8080), ensure json is enabled under search.formats in SearXNG settings.yml, click Test Connection, and flip Web Search on in the Tools popover (an amber dot highlights active web access).',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'voice',
    title: 'Offline Voice Setup',
    category: 'Extensions',
    summary:
      'Setting up local whisper.cpp dictation, macOS say TTS, optional Kokoro-82M neural voices, and WKWebView microphone permissions.',
    sections: [
      {
        id: 'whisper-stt',
        heading: 'Local Dictation with whisper.cpp',
        blocks: [
          {
            type: 'paragraph',
            text: 'Clicking the microphone button in the prompt pill captures audio via Web Audio API directly in-browser, resamples to 16 kHz mono 16-bit PCM WAV, releases the microphone stream immediately on stop, and sends the buffer to POST /api/voice/transcribe.',
          },
          {
            type: 'code',
            language: 'bash',
            label: 'Install whisper-cli & Default Base Model',
            code: `brew install whisper-cpp
mkdir -p ~/.kora/models
curl -L -o ~/.kora/models/ggml-base.en.bin \\
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin`,
          },
          {
            type: 'paragraph',
            text: 'Kora detects whisper-cli across /opt/homebrew/bin, /usr/local/bin, and PATH, runs -m <modelPath> -f <tempWav> -nt -np (adding -l auto automatically for multilingual models not ending in .en.bin), strips [BLANK_AUDIO] markers, and deletes temporary WAV files inside finally.',
          },
        ],
      },
      {
        id: 'dual-tts-engines',
        heading: 'Read Aloud: macOS say vs Kokoro-82M',
        blocks: [
          {
            type: 'list',
            items: [
              'macOS System Voice (Zero-Download Default): Uses Apple say via execFile with a temp text file and --data-format=LEI16@22050 to synthesize WAV audio immediately with zero extra downloads.',
              'Kokoro-82M (Natural Local AI Voice): Lazily loads onnx-community/Kokoro-82M-v1.0-ONNX (q8, CPU) via kokoro-js. Click Initialize / Warm Up Kokoro in Settings → Voice while online to cache weights locally; if uncached offline, Kora falls back seamlessly to macOS say with an X-Kora-TTS-Fallback notice.',
              'Speech Sanitizer: Strips fenced code blocks, URLs, Markdown syntax, HTML tags, thinking traces, and tool JSON before reading assistant replies.',
            ],
          },
        ],
      },
      {
        id: 'wkwebview-mic-permission',
        heading: 'macOS Microphone Permissions',
        blocks: [
          {
            type: 'paragraph',
            text: 'Kora.app declares NSMicrophoneUsageDescription in Info.plist and implements WKUIDelegate requestMediaCapturePermissionFor for localhost / 127.0.0.1. If you previously denied access, re-enable Kora under System Settings → Privacy & Security → Microphone.',
          },
        ],
      },
    ],
  },
  {
    slug: 'fine-tuning',
    title: 'Fine-Tune Your Own kora Model',
    category: 'Advanced',
    summary:
      'Complete end-to-end Apple Silicon workflow from Thumbs Up curation in Kora to an Ollama kora:latest GGUF model via mlx-lm and llama.cpp.',
    sections: [
      {
        id: 'dataset-curation',
        heading: '1. Curate & Export Training Splits',
        blocks: [
          {
            type: 'paragraph',
            text: 'Click the Thumbs Up button under replies in Kora to save clean single-line JSON entries (excluding thinking traces, tool JSON, and base64 blobs) to data/training_data.jsonl. Open Settings → Data & Training and click Export train / valid Split to download kora-lora-split.zip containing shuffled 90% train.jsonl and 10% valid.jsonl files.',
          },
        ],
      },
      {
        id: 'mlx-env-and-train',
        heading: '2. Train QLoRA Adapter with mlx-lm (Apple Silicon)',
        blocks: [
          {
            type: 'code',
            language: 'bash',
            label: 'Create Python 3.12 ARM64 Environment & Train LoRA',
            code: `# Create dedicated ARM64 Python environment
python3.12 -m venv ~/.venvs/kora-mlx
source ~/.venvs/kora-mlx/bin/activate
pip install --upgrade "mlx-lm[train]"

# Unzip your exported split into ./mlx-data/ (containing train.jsonl & valid.jsonl)
mkdir -p ./mlx-data ./adapters
unzip kora-lora-split.zip -d ./mlx-data

# Run LoRA fine-tuning on Qwen2.5-7B-Instruct (4-bit)
mlx_lm.lora \\
  --model mlx-community/Qwen2.5-7B-Instruct-4bit \\
  --train \\
  --data ./mlx-data \\
  --batch-size 1 \\
  --num-layers 16 \\
  --iters 400 \\
  --learning-rate 1e-5 \\
  --steps-per-eval 50 \\
  --adapter-path ./adapters`,
          },
        ],
      },
      {
        id: 'fuse-and-quantize',
        heading: '3. Fuse Adapter, Convert to GGUF & Register in Ollama',
        blocks: [
          {
            type: 'code',
            language: 'bash',
            label: 'Fuse with --dequantize, Quantize Q4_K_M & Create Ollama Model',
            code: `# 1. Dequantize + fuse adapter into an FP16 Hugging Face directory
mlx_lm.fuse \\
  --model mlx-community/Qwen2.5-7B-Instruct-4bit \\
  --adapter-path ./adapters \\
  --save-path ./kora-fused-fp16 \\
  --dequantize

# 2. Convert to FP16 GGUF and quantize to Q4_K_M using llama.cpp
python /path/to/llama.cpp/convert_hf_to_gguf.py ./kora-fused-fp16 --outfile ./kora-f16.gguf
/path/to/llama.cpp/build/bin/llama-quantize ./kora-f16.gguf ./kora-q4_k_m.gguf Q4_K_M

# 3. Copy Modelfile.example -> Modelfile and register kora:latest in Ollama
cp Modelfile.example Modelfile
ollama create kora -f Modelfile`,
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Verify Your Fine-Tune Inside Kora',
            text: 'Click Refresh in Kora’s top-left model selector and choose kora:latest (~4.7 GB). Test prompts on identity ("Who are you?"), offline limits, and coding style.',
          },
        ],
      },
    ],
  },
  {
    slug: 'security-and-troubleshooting',
    title: 'Security, Source Build & Fixes',
    category: 'Reference',
    summary:
      'Security invariants, building Kora.app or release DMGs from source, and solutions for common macOS setup issues.',
    sections: [
      {
        id: 'security-architecture',
        heading: 'Security Guarantees in Code',
        blocks: [
          {
            type: 'list',
            items: [
              'Sandboxed Canvas Iframe: Renders with sandbox="allow-scripts allow-forms" (without allow-same-origin) plus an injected CSP meta tag (default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'). Parent message listeners validate event.source === iframeRef.current?.contentWindow.',
              'Path Safety: search_notes and read_note canonicalize paths via fs.realpathSync and check realTarget.startsWith(realRoot + path.sep).',
              'Subprocess Hygiene: All OS calls (osascript, whisper-cli, say) use execFile argument arrays—never shell interpolation.',
            ],
          },
        ],
      },
      {
        id: 'build-from-source',
        heading: 'Building Kora.app & Release DMGs',
        blocks: [
          {
            type: 'code',
            language: 'bash',
            label: 'Local Build & Release Packaging',
            code: `# Build and install /Applications/Kora.app pointing to your checkout
npm install
./scripts/build-mac-app.sh

# Package standalone DMG + ZIP + SHA256SUMS.txt into release/
./scripts/package-release.sh

# Stop a detached background Kora server manually if needed
./scripts/stop-kora.sh`,
          },
        ],
      },
      {
        id: 'troubleshooting',
        heading: 'Common Troubleshooting Fixes',
        blocks: [
          {
            type: 'table',
            headers: ['Symptom', 'Cause & Exact Fix'],
            rows: [
              ['"Kora is damaged" or Gatekeeper block', 'Run xattr -cr /Applications/Kora.app because community releases are ad-hoc signed.'],
              ['ERR_CONNECTION_REFUSED on launch', 'Check ~/.kora/kora.log. Verify Node.js 20+ is installed (brew install node) and port 3001 is free.'],
              ['EADDRINUSE: address already in use :::3001', 'Run ./scripts/stop-kora.sh or lsof -i :3001 and stop the existing process.'],
              ['mflux-generate-flux2: command not found', 'Run uv tool update-shell (writes ~/.zshenv) and then source ~/.zshenv. Kora.app automatically checks ~/.local/bin even from Finder.'],
              ['Slow or reset HF Xet download (Connection reset by peer on text_encoder/0.safetensors)', 'Open Settings → Image Studio, click Clear Incomplete Shards in the Model Cache panel, and enable Disable HF Xet (Stable Downloads) (HF_HUB_DISABLE_XET=1).'],
              ['Where to inspect raw Image Studio failures', 'Open ~/.kora/logs/image-studio-last.log (or temp-dir fallback if home logs dir is unavailable) to view the exact mflux command, stderr, and exit code.'],
              ['"whisper-cli was not found"', 'Install whisper.cpp (brew install whisper-cpp) and place ggml-base.en.bin in ~/.kora/models/.'],
              ['Microphone permission denied in Kora.app', 'Check System Settings → Privacy & Security → Microphone and ensure Kora is allowed.'],
              ['sqlite-vec warning on startup', 'Kora automatically falls back to float32 BLOB cosine similarity—hybrid RAG continues working cleanly.'],
              ['Kokoro TTS unavailable offline', 'Kora automatically falls back to macOS say and emits an X-Kora-TTS-Fallback notice. Cache Kokoro weights once via Settings → Voice.'],
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'image-studio',
    title: 'Image Studio (Offline MLX & Editing)',
    category: 'Capabilities',
    summary:
      'Generate and iteratively edit images 100% locally on Apple Silicon using mflux v0.25+, with verified Ollama unload, small encoder/decoder toggles, and multi-turn edit chains.',
    sections: [
      {
        id: 'local-mflux-setup',
        heading: 'Local mflux Setup (Apple Silicon)',
        blocks: [
          {
            type: 'paragraph',
            text: 'Kora Image Studio runs 100% locally using mflux v0.25+ on Apple Silicon (MLX). No cloud account or API key is required for local generation or multi-turn image editing.',
          },
          {
            type: 'code',
            language: 'bash',
            label: 'Install mflux CLI via uv',
            code: `brew install uv
uv tool install --upgrade mflux
uv tool update-shell
source ~/.zshenv
# Verify available binaries (~/.local/bin/mflux-generate-flux2)
which mflux-generate-flux2 mflux-generate-flux2-edit`,
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Automatic Finder-Safe PATH Discovery',
            text: 'Kora resolves mflux binaries across ~/.local/bin, /opt/homebrew/bin, /usr/local/bin, and $PATH automatically—so Kora.app finds uv tool binaries even when launched from Finder, Spotlight, or the Dock.',
          },
        ],
      },
      {
        id: 'wired-cli-flags',
        heading: 'Wired mflux CLI Flags & Small Encoder / Decoder',
        blocks: [
          {
            type: 'paragraph',
            text: 'By default Kora invokes mflux-generate-flux2 (or mflux-generate-flux2-edit when reference images are attached) with --model mflux-community/flux2-klein-4b-mflux-q4 --base-model flux2-klein-4b, --steps 4, --guidance 1.0, --low-ram, --mlx-cache-limit-gb 8, --prompt-file, and --no-exif.',
          },
          {
            type: 'table',
            headers: ['Toggle / Flag', 'Default', 'Impact on 16 GB Apple Silicon'],
            rows: [
              ['Small Text Encoder (--small-text-encoder)', 'ON (true)', 'Saves ~2.13 GB of download/memory footprint vs full encoder (256-token prompt cap).'],
              ['Small VAE Decoder (--small-decoder)', 'ON (true)', 'Reduces peak VAE decode RAM pressure during generation and editing.'],
              ['Low-RAM (--low-ram)', 'ON (true)', 'Frees intermediate weights between pipeline stages.'],
              ['Strip EXIF (--no-exif)', 'ON (true)', 'Prevents prompt/seed metadata from being embedded in exported PNGs.'],
            ],
          },
          {
            type: 'callout',
            tone: 'info',
            title: 'Existing Database Upgrade Note',
            text: 'If you upgraded from an earlier local DB created before these defaults were enabled, open Settings → Image Studio and flip both Small Text Encoder and Small VAE Decoder ON manually.',
          },
        ],
      },
      {
        id: 'models-and-16gb-tuning',
        heading: 'Models, Memory Unload & Smoke-Test Timings',
        blocks: [
          {
            type: 'table',
            headers: ['Model', 'Capabilities', 'Memory Notes'],
            rows: [
              ['mflux-community/flux2-klein-4b-mflux-q4 (--base-model flux2-klein-4b)', 'Generate + Multi-turn Edit', 'Default 4-bit quantized model tuned for 16 GB Apple Silicon Macs (4 steps, --guidance 1.0).'],
              ['z-image-turbo', 'Fast Text-to-Image', '6B turbo model (9 default steps); supports --small-text-encoder. Does not support image editing.'],
              ['flux3-image-klein', 'Generate + Multi-turn Edit', '16 default steps; requires 24 GB+ unified memory for smooth execution.'],
            ],
          },
          {
            type: 'paragraph',
            text: 'Before spawning mflux, Kora unloads active Ollama models via POST /api/generate (keep_alive: 0), polls GET /api/ps for up to 6 seconds with an ollama stop <model> fallback, and enforces a 409 single-job lock so a 9.5 GB LLM and diffusion weights never collide in 16 GB unified memory.',
          },
          {
            type: 'callout',
            tone: 'info',
            title: 'Observed Local Benchmarks (M4 · 16 GB · 512×512 Draft)',
            text: 'With Small Text Encoder + Small VAE Decoder enabled at 4 steps: ~23 s generate, ~40 s edit. Actual times vary with resolution, cache state, power mode, and background apps. Raw CLI logs are saved to ~/.kora/logs/image-studio-last.log.',
          },
        ],
      },
      {
        id: 'multi-turn-editing',
        heading: 'Multi-Turn Editing, Compare & Lineage',
        blocks: [
          {
            type: 'list',
            items: [
              'Prompt Bar Mode: Toggle Image inside PromptBar.tsx to choose Aspect Ratio (1:1, 16:9, 9:16, 4:3, 3:4), Quality (Draft 512 / Balanced 768 / Sharp 1024), optional Ollama Enhance prompt refinement, Seed, and Low-RAM.',
              'Iterative Edits & Lineage: Click Edit on any generated card (or attach/paste an image while Image mode is active) to invoke mflux-generate-flux2-edit --image-paths and track parent-child chains via /api/images/chain/:id.',
              'GeneratedImageCard Controls: Live SSE progress stages, 1 s elapsed timer, Cancel (process-group SIGTERM → SIGKILL), lightbox, Variation, draggable Before/After Compare slider, Inspect metadata, Copy Prompt, Download PNG, and Ask Vision handoff.',
              'Images Gallery: Browse, search, inspect, and delete all creations in the sidebar Images tab (backed by the generated_images table in data/kora.db).',
              'Model Cache Manager (v1.2.0): Inspect cached Hugging Face weights in Settings → Image Studio, safely remove stalled *.incomplete shards (realpathSync-confined, 409 lock while generating), delete individual repos, copy ~/.kora/logs/image-studio-last.log, or toggle Disable HF Xet (HF_HUB_DISABLE_XET=1).',
            ],
          },
        ],
      },
      {
        id: 'gemini-byok',
        heading: 'Optional Gemini Nano Banana 3 (BYOK)',
        blocks: [
          {
            type: 'callout',
            tone: 'warning',
            title: 'Disabled by Default — Paid Tier Only',
            text: 'gemini-nano-banana-3 is strictly opt-in under Settings → Image Studio (imageProvider defaults to local-mflux). Google AI Studio requires a paid API tier for Gemini Nano Banana 3 image generation, and enabling it sends prompts and reference images to Google servers.',
          },
          {
            type: 'paragraph',
            text: 'When configured, your API key is stored write-only inside data/kora.db (never returned in settings GET payloads) and sent solely via the x-goog-api-key header when Gemini Nano Banana 3 is selected as the active provider.',
          },
        ],
      },
    ],
  },
  {
    slug: 'setup-backups-updates',
    title: 'Setup Wizard, Updates & Backups',
    category: 'Capabilities',
    summary:
      'First-run dependency checklist, opt-in GitHub update checker, Obsidian/Notion Markdown chat export, and portable secret-stripped .zip backups.',
    sections: [
      {
        id: 'setup-wizard',
        heading: 'First-Run Setup Wizard',
        blocks: [
          {
            type: 'paragraph',
            text: 'On first launch (and anytime via Settings → General → Run Setup Wizard), Kora checks Apple Silicon hardware, unified memory tier, free disk space (< 15 GB warning), Ollama, whisper.cpp, and mflux across $PATH, ~/.local/bin, /opt/homebrew/bin, and /usr/local/bin.',
          },
          {
            type: 'list',
            items: [
              'One-click streaming Ollama pull for gemma4:e4b with live progress, Cancel button, and strict model-name validation.',
              'Auto-enables Small Text Encoder (~2.4 GB vs ~8.0 GB, 256-token prompt cap) and Small VAE Decoder on Macs with ≤ 18 GB unified memory.',
              'Copyable install commands for missing optional dependencies (whisper-cpp, mflux via uv).',
            ],
          },
        ],
      },
      {
        id: 'opt-in-updates',
        heading: 'Opt-In In-App Update Checker',
        blocks: [
          {
            type: 'paragraph',
            text: 'To keep Kora strictly offline by default, autoCheckUpdates is false on fresh installs. Enable it in the Setup Wizard or Settings → General → Updates, or click Check for updates manually anytime. Results are cached for 6 hours, compared strictly via SemVer against GitHub Releases latest, and degrade silently when offline.',
          },
        ],
      },
      {
        id: 'portable-backups',
        heading: 'Portable Backups & Markdown Export',
        blocks: [
          {
            type: 'list',
            items: [
              'Chat Markdown Export: Click the download icon on any chat in the sidebar to export Obsidian/Notion-ready Markdown with YAML frontmatter, fenced code blocks, RAG citations, and image prompts.',
              'Full .zip Backup Export: Safely checkpoints SQLite (wal_checkpoint(PASSIVE) + VACUUM INTO), copies data/images/ (excluding tmp/), archives via /usr/bin/ditto, and strips geminiApiKey from the snapshot copy by default unless Include API secrets is checked.',
              'Safe .zip Restore: Validates archive entries against zip-slip traversal, checks SQLite format 3 magic bytes, and snapshots your existing data directory to .bak-<timestamp> before swapping.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'changelog',
    title: 'Changelog (v1.2.0, v1.1.0 & v1.0.0)',
    category: 'Reference',
    summary: 'Complete release history for Kora, synced with CHANGELOG.md.',
    sections: [
      {
        id: 'v1-2-0',
        heading: 'v1.2.0 — 2027-01-01',
        blocks: [
          {
            type: 'paragraph',
            text: 'First official GitHub Release published since v1.0.0 — bundles v1.1.0 Image Studio alongside onboarding, reliability, and portability upgrades.',
          },
          {
            type: 'list',
            items: [
              'Added: First-run Setup Wizard (server/system.js, SetupWizard.tsx) with hardware/RAM/disk checks, Finder-safe dependency detection, streaming gemma4:e4b pull with cancel & regex guard, and ≤ 18 GB small-encoder defaults.',
              'Added: Image Studio Model Cache Manager (server/imageGen.js, SettingsModal.tsx) with HF_HUB_CACHE inspection, realpathSync-confined Clear Incomplete Shards & per-repo deletion (409 lock), log path copy, and HF_HUB_DISABLE_XET=1 stability toggle.',
              'Added: Opt-in In-App Update Checker (server/updates.js, UpdateModal.tsx, Sidebar.tsx) with autoCheckUpdates: false default, 6 h TTL cache, strict SemVer compare, and offline-safe degradation.',
              'Added: Portable Backup & Markdown Export (server/backup.js) with Obsidian/Notion .md export and full .zip backup/restore (secrets stripped by default, zip-slip & SQLite magic checks, .bak-<timestamp> safeguard).',
            ],
          },
        ],
      },
      {
        id: 'v1-1-0',
        heading: 'v1.1.0 — 2026-12-21',
        blocks: [
          {
            type: 'paragraph',
            text: 'Introduces offline-first Image Studio on Apple Silicon via mflux v0.25+, directional Light/Dark theme pulse transitions, and documentation portal upgrades.',
          },
          {
            type: 'list',
            items: [
              'Added: Image Studio (mflux-generate-flux2 / mflux-generate-flux2-edit with --model mflux-community/flux2-klein-4b-mflux-q4 --base-model flux2-klein-4b), inline Image mode pill in PromptBar.tsx, GeneratedImageCard.tsx with SSE stages + 1 s timer + Cancel + Before/After Compare + lineage (/api/images/chain/:id), ImagesGalleryView.tsx sidebar tab, and Image Studio tab in SettingsModal.tsx.',
              'Added: generated_images SQLite table + indexes + CRUD/chain methods, ~/.kora/logs/image-studio-last.log debug stream, optional disabled-by-default Gemini Nano Banana 3 BYOK, directional toggleThemeWithPulse.ts transition across app and website, IntroLoader, pinned floating PillNav with full-bleed circular logo mark, and download helper toast.',
              'Changed: Verified Ollama unload (POST /api/generate keep_alive: 0 + GET /api/ps polling up to 6 s + ollama stop fallback), defaulted imageSmallTextEncoder and imageSmallDecoder to true, Finder-safe mflux binary discovery (~/.local/bin, /opt/homebrew/bin, /usr/local/bin, $PATH), and primary docs URL set to https://kora-mac.vercel.app (mirror: GitHub Pages).',
              'Fixed: Filtered noisy HF Hub warnings and raw tqdm bars (isNoisyHfWarningLine, classifyMfluxProgressLine, extractMfluxError), detached process-group cancel (-child.pid SIGTERM → 1500 ms → SIGKILL) wired into shutdownGracefully, and pinned PillNav + theme-pulse-switching snapshot guard.',
              'Security: --prompt-file passing, --no-exif default, spawn arg arrays (no shell), fs.realpathSync confinement on image routes, 409 single-job lock, and strict offline default.',
            ],
          },
        ],
      },
      {
        id: 'v1-0-0',
        heading: 'v1.0.0 — 2026-12-19',
        blocks: [
          {
            type: 'paragraph',
            text: 'Initial open-source release of Kora for macOS Apple Silicon.',
          },
          {
            type: 'list',
            items: [
              'Native Swift WKWebView macOS shell (Kora.app), dark/light UI, and streaming NDJSON proxy.',
              'Fast / Think reasoning toggle, multimodal Vision input, SQLite WAL + FTS5 + sqlite-vec Hybrid RRF RAG, and persistent cross-chat Memory.',
              'Sandboxed Live Preview Canvas (sandbox="allow-scripts allow-forms" + offline CSP), built-in local tools, and @modelcontextprotocol/client v2 host.',
              'Offline Voice (whisper.cpp STT + macOS say / Kokoro-82M TTS), MLX LoRA dataset curation, and standalone docs portal.',
            ],
          },
        ],
      },
    ],
  },
];
