export type ArtifactLanguage = 'html' | 'svg' | 'css' | 'js';
export type SvgBackdrop = 'light' | 'dark' | 'checkerboard';

export interface FencedCodeBlock {
  index: number;
  language: string;
  code: string;
  isClosed: boolean;
}

export interface ResolvedArtifact {
  messageId: string;
  blockIndex: number;
  language: ArtifactLanguage;
  rawLanguage: string;
  title: string;
  filename: string;
  mimeType: string;
  rawCode: string;
  bundledCss: string;
  bundledJs: string;
  bundledLabel: string | null;
  isClosed: boolean;
}

export const OFFLINE_CSP_META =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none';">`;

const CONSOLE_BRIDGE_SCRIPT = `<script>
(function() {
  function formatArg(val) {
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    if (val instanceof Error) return val.stack || val.message || String(val);
    if (typeof val === 'object') {
      try { return JSON.stringify(val); } catch (e) { return String(val); }
    }
    return String(val);
  }
  function emit(level, args) {
    var text = Array.prototype.slice.call(args).map(formatArg).join(' ');
    try {
      window.parent.postMessage({ type: 'kora-preview-console', level: level, text: text }, '*');
    } catch (e) {}
    var el = document.getElementById('kora-js-console');
    if (el) {
      var line = document.createElement('div');
      line.className = 'kora-console-line level-' + level;
      line.textContent = '[' + level.toUpperCase() + '] ' + text;
      el.appendChild(line);
    }
  }
  var origLog = console.log;
  var origWarn = console.warn;
  var origErr = console.error;
  console.log = function() { emit('log', arguments); if (origLog) origLog.apply(console, arguments); };
  console.warn = function() { emit('warn', arguments); if (origWarn) origWarn.apply(console, arguments); };
  console.error = function() { emit('error', arguments); if (origErr) origErr.apply(console, arguments); };
  window.onerror = function(msg, src, line, col, err) {
    var detail = err && err.message ? err.message : String(msg);
    if (line) detail += ' (line ' + line + (col ? ':' + col : '') + ')';
    emit('error', [detail]);
  };
  window.addEventListener('unhandledrejection', function(ev) {
    var reason = ev && ev.reason ? formatArg(ev.reason) : 'Unhandled promise rejection';
    emit('error', [reason]);
  });
})();
</script>`;

export function normalizeArtifactLanguage(
  language: string,
  code: string
): ArtifactLanguage | null {
  const lang = language.toLowerCase().trim();
  if (lang === 'html' || lang === 'htm') return 'html';
  if (lang === 'svg') return 'svg';
  if (lang === 'xml' && code.toLowerCase().includes('<svg')) return 'svg';
  if (lang === 'css') return 'css';
  if (lang === 'js' || lang === 'javascript') return 'js';
  return null;
}

export function isPreviewableBlock(language: string, code: string): boolean {
  return normalizeArtifactLanguage(language, code) !== null;
}

export function extractFencedBlocks(markdown: string): FencedCodeBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: FencedCodeBlock[] = [];

  let inFence = false;
  let currentLang = '';
  let currentLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trimStart();
    if (!inFence) {
      const openMatch = /^```([^\s`]*)/.exec(trimmed);
      if (openMatch) {
        inFence = true;
        currentLang = openMatch[1] || '';
        currentLines = [];
      }
    } else if (/^```\s*$/.test(trimmed)) {
      blocks.push({
        index: blocks.length,
        language: currentLang,
        code: currentLines.join('\n'),
        isClosed: true,
      });
      inFence = false;
      currentLang = '';
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }

  if (inFence) {
    blocks.push({
      index: blocks.length,
      language: currentLang,
      code: currentLines.join('\n'),
      isClosed: false,
    });
  }

  return blocks;
}

function slugifyFilename(title: string, ext: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${slug || 'artifact'}.${ext}`;
}

function deriveTitleAndFilename(
  language: ArtifactLanguage,
  code: string
): { title: string; filename: string; mimeType: string } {
  const extMap: Record<ArtifactLanguage, { ext: string; mime: string; fallbackTitle: string; fallbackFile: string }> = {
    html: { ext: 'html', mime: 'text/html;charset=utf-8', fallbackTitle: 'widget.html', fallbackFile: 'widget.html' },
    svg: { ext: 'svg', mime: 'image/svg+xml;charset=utf-8', fallbackTitle: 'graphic.svg', fallbackFile: 'graphic.svg' },
    css: { ext: 'css', mime: 'text/css;charset=utf-8', fallbackTitle: 'styles.css', fallbackFile: 'styles.css' },
    js: { ext: 'js', mime: 'text/javascript;charset=utf-8', fallbackTitle: 'script.js', fallbackFile: 'script.js' },
  };
  const meta = extMap[language];

  let derived: string | null = null;
  if (language === 'html') {
    const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(code);
    const h1Match = /<h1[^>]*>([^<]+)<\/h1>/i.exec(code);
    const commentMatch = /<!--\s*([^-\n]+?)\s*-->/.exec(code);
    derived = (titleMatch?.[1] || h1Match?.[1] || commentMatch?.[1] || '').trim() || null;
  } else if (language === 'svg') {
    const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(code);
    const commentMatch = /<!--\s*([^-\n]+?)\s*-->/.exec(code);
    derived = (titleMatch?.[1] || commentMatch?.[1] || '').trim() || null;
  } else {
    const commentMatch = /(?:\/\/|\/\*)\s*([^\n*]+)/.exec(code);
    derived = commentMatch?.[1]?.trim() || null;
  }

  if (!derived) {
    return {
      title: meta.fallbackTitle,
      filename: meta.fallbackFile,
      mimeType: meta.mime,
    };
  }

  return {
    title: derived.slice(0, 48),
    filename: slugifyFilename(derived, meta.ext),
    mimeType: meta.mime,
  };
}

export function resolveArtifactFromMessage({
  messageId,
  markdown,
  blockIndex,
  fallbackLanguage,
  fallbackCode,
}: {
  messageId: string;
  markdown: string;
  blockIndex: number;
  fallbackLanguage: string;
  fallbackCode: string;
}): ResolvedArtifact {
  const blocks = extractFencedBlocks(markdown);
  const targetBlock = blocks[blockIndex];

  const rawLanguage = targetBlock?.language || fallbackLanguage;
  const rawCode = targetBlock?.code ?? fallbackCode;
  const isClosed = targetBlock ? targetBlock.isClosed : true;
  const language = normalizeArtifactLanguage(rawLanguage, rawCode) ?? 'html';

  let bundledCss = '';
  let bundledJs = '';
  let bundledLabel: string | null = null;

  if (language === 'html' && blocks.length > 1) {
    const cssParts = blocks
      .filter((b, i) => i !== blockIndex && normalizeArtifactLanguage(b.language, b.code) === 'css')
      .map((b) => b.code);
    const jsParts = blocks
      .filter((b, i) => i !== blockIndex && normalizeArtifactLanguage(b.language, b.code) === 'js')
      .map((b) => b.code);

    if (cssParts.length > 0) bundledCss = cssParts.join('\n\n');
    if (jsParts.length > 0) bundledJs = jsParts.join('\n\n');

    if (bundledCss && bundledJs) {
      bundledLabel = 'Bundled CSS + JS';
    } else if (bundledCss) {
      bundledLabel = 'Bundled CSS';
    } else if (bundledJs) {
      bundledLabel = 'Bundled JS';
    }
  }

  const { title, filename, mimeType } = deriveTitleAndFilename(language, rawCode);

  return {
    messageId,
    blockIndex,
    language,
    rawLanguage,
    title,
    filename,
    mimeType,
    rawCode,
    bundledCss,
    bundledJs,
    bundledLabel,
    isClosed,
  };
}

export function hasExternalUrls(code: string): boolean {
  const patterns = [
    /<script[^>]+src\s*=\s*["']https?:\/\//i,
    /<link[^>]+href\s*=\s*["']https?:\/\//i,
    /<img[^>]+src\s*=\s*["']https?:\/\//i,
    /<source[^>]+src\s*=\s*["']https?:\/\//i,
    /url\(\s*["']?https?:\/\//i,
    /@import\s+["']https?:\/\//i,
  ];
  return patterns.some((re) => re.test(code));
}

function injectIntoHeadAndBody(
  htmlDoc: string,
  headPrefix: string,
  extraCss: string,
  extraJs: string
): string {
  let out = htmlDoc;
  const styleBlock = extraCss ? `<style>\n${extraCss}\n</style>` : '';
  const scriptBlock = extraJs ? `<script>\n${extraJs}\n</script>` : '';

  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (match) => `${match}\n${headPrefix}`);
  } else if (/<html[^>]*>/i.test(out)) {
    out = out.replace(/<html[^>]*>/i, (match) => `${match}\n<head>\n${headPrefix}\n</head>`);
  } else {
    out = `<!doctype html><html><head>${headPrefix}</head><body>${out}</body></html>`;
  }

  if (styleBlock) {
    if (/<\/head>/i.test(out)) {
      out = out.replace(/<\/head>/i, `${styleBlock}\n</head>`);
    } else {
      out = `${styleBlock}\n${out}`;
    }
  }

  if (scriptBlock) {
    if (/<\/body>/i.test(out)) {
      out = out.replace(/<\/body>/i, `${scriptBlock}\n</body>`);
    } else if (/<\/html>/i.test(out)) {
      out = out.replace(/<\/html>/i, `${scriptBlock}\n</html>`);
    } else {
      out = `${out}\n${scriptBlock}`;
    }
  }

  return out;
}

export function buildSandboxedSrcdoc({
  language,
  code,
  bundledCss = '',
  bundledJs = '',
  svgBackdrop = 'checkerboard',
}: {
  language: ArtifactLanguage;
  code: string;
  bundledCss?: string;
  bundledJs?: string;
  svgBackdrop?: SvgBackdrop;
}): string {
  const headPrefix = `${OFFLINE_CSP_META}\n${CONSOLE_BRIDGE_SCRIPT}`;

  if (language === 'html') {
    const isFullDoc = /<!doctype|<html[\s>]/i.test(code);
    if (isFullDoc) {
      return injectIntoHeadAndBody(code, headPrefix, bundledCss, bundledJs);
    }

    const baseReset = `<style>*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;}</style>`;
    const extraStyle = bundledCss ? `<style>\n${bundledCss}\n</style>` : '';
    const extraScript = bundledJs ? `<script>\n${bundledJs}\n</script>` : '';
    return `<!doctype html>
<html>
<head>
${headPrefix}
${baseReset}
${extraStyle}
</head>
<body>
${code}
${extraScript}
</body>
</html>`;
  }

  if (language === 'svg') {
    const backdropCss =
      svgBackdrop === 'light'
        ? 'background: #ffffff;'
        : svgBackdrop === 'dark'
        ? 'background: #131314;'
        : 'background-color: #1c1d1f; background-image: linear-gradient(45deg, #26282b 25%, transparent 25%), linear-gradient(-45deg, #26282b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #26282b 75%), linear-gradient(-45deg, transparent 75%, #26282b 75%); background-size: 20px 20px; background-position: 0 0, 0 10px, 10px -10px, -10px 0;';

    return `<!doctype html>
<html>
<head>
${headPrefix}
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    width: 100%;
    height: 100%;
    ${backdropCss}
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    overflow: hidden;
  }
  svg {
    max-width: 100%;
    max-height: 100%;
    width: auto;
    height: auto;
  }
</style>
</head>
<body>
${code}
</body>
</html>`;
  }

  if (language === 'css') {
    return `<!doctype html>
<html>
<head>
${headPrefix}
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f8fafc; color: #0f172a; }
</style>
<style>
${code}
</style>
</head>
<body>
  <div class="container">
    <header>
      <h1>CSS Preview Heading</h1>
      <p>Sample paragraph text inside a live preview harness for your stylesheet.</p>
    </header>
    <div class="card">
      <h2>Sample Card</h2>
      <p>Interactive elements below respond to your CSS rules.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin:14px 0;">
        <button class="btn primary" type="button">Primary Button</button>
        <button class="btn secondary" type="button">Secondary Button</button>
      </div>
      <input type="text" placeholder="Sample text input" style="padding:8px 12px;" />
    </div>
  </div>
</body>
</html>`;
  }

  // language === 'js'
  const escapedCode = code.replace(/<\/script>/gi, '<\\/script>');
  return `<!doctype html>
<html>
<head>
${headPrefix}
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 18px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    background: #131314;
    color: #e3e3e3;
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-height: 100vh;
  }
  #app:empty::before {
    content: 'DOM mount (#app) — output renders below';
    font-size: 12px;
    color: #9aa0a6;
  }
  #kora-js-console {
    background: #1e1f20;
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 12px;
    padding: 12px 14px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    font-size: 12.5px;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-word;
  }
  #kora-js-console:empty::before {
    content: 'Console output will appear here...';
    color: #9aa0a6;
  }
  .kora-console-line.level-warn { color: #fdd663; }
  .kora-console-line.level-error { color: #f28b82; }
</style>
</head>
<body>
  <div id="app"></div>
  <div id="kora-js-console" aria-label="Script console output"></div>
  <script>
${escapedCode}
  </script>
</body>
</html>`;
}
