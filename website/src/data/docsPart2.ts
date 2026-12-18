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
];
