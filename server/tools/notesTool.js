import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_EXTENSIONS = new Set(['.md', '.txt', '.csv', '.json']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.obsidian', '.trash', 'dist', 'build']);
const MAX_SCAN_FILES = 2000;
const MAX_READ_BYTES = 512 * 1024;

export const searchNotesToolDefinition = {
  type: 'function',
  function: {
    name: 'search_notes',
    description:
      'Search local plain-text and Markdown notes (.md, .txt, .csv, .json) in the user allowlisted notes folder by filename or content.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Keyword or phrase to search for across note filenames and contents.',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of matching notes to return (default 8, max 20).',
        },
      },
      required: ['query'],
    },
  },
};

export const readNoteToolDefinition = {
  type: 'function',
  function: {
    name: 'read_note',
    description:
      'Read the contents of a specific local note file from the user allowlisted notes folder using its relative path.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative path of the note file inside the notes folder (as returned by search_notes).',
        },
      },
      required: ['path'],
    },
  },
};

function resolveAllowlistedRoot(notesFolderPath) {
  const raw = typeof notesFolderPath === 'string' ? notesFolderPath.trim() : '';
  if (!raw) {
    throw new Error('No local notes folder is configured in Kora Settings.');
  }
  const resolved = path.resolve(raw);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Configured notes folder does not exist: ${resolved}`);
  }
  const realRoot = fs.realpathSync(resolved);
  const stat = fs.statSync(realRoot);
  if (!stat.isDirectory()) {
    throw new Error(`Configured notes path is not a directory: ${realRoot}`);
  }
  return realRoot;
}

function assertPathInsideRoot(realRoot, targetPath) {
  const candidate = path.resolve(realRoot, String(targetPath || ''));
  if (!fs.existsSync(candidate)) {
    throw new Error('Requested note path does not exist.');
  }
  const realTarget = fs.realpathSync(candidate);
  if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
    throw new Error('Access denied: path escapes the allowlisted notes folder.');
  }
  return realTarget;
}

function collectAllowedFiles(realRoot) {
  const files = [];
  const visitedDirs = new Set([realRoot]);

  function walk(currentDir) {
    if (files.length >= MAX_SCAN_FILES) return;
    let entries = [];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (files.length >= MAX_SCAN_FILES) break;
      if (entry.name.startsWith('.') && entry.name !== '.') continue;
      if (SKIP_DIRS.has(entry.name)) continue;

      const absPath = path.join(currentDir, entry.name);
      let realEntry;
      try {
        realEntry = fs.realpathSync(absPath);
      } catch {
        continue;
      }

      // Block symlink escapes outside allowlisted root
      if (realEntry !== realRoot && !realEntry.startsWith(realRoot + path.sep)) {
        continue;
      }

      let st;
      try {
        st = fs.statSync(realEntry);
      } catch {
        continue;
      }

      if (st.isDirectory()) {
        if (!visitedDirs.has(realEntry)) {
          visitedDirs.add(realEntry);
          walk(realEntry);
        }
      } else if (st.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ALLOWED_EXTENSIONS.has(ext)) {
          files.push({
            absPath: realEntry,
            relPath: path.relative(realRoot, realEntry),
            size: st.size,
            mtimeMs: st.mtimeMs,
          });
        }
      }
    }
  }

  walk(realRoot);
  return files;
}

export function countIndexableNotes(notesFolderPath) {
  try {
    const realRoot = resolveAllowlistedRoot(notesFolderPath);
    const files = collectAllowedFiles(realRoot);
    return { valid: true, root: realRoot, count: files.length };
  } catch (err) {
    return {
      valid: false,
      root: '',
      count: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function executeSearchNotes(args = {}, context = {}) {
  const realRoot = resolveAllowlistedRoot(context.notesFolderPath);
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  const limit = Math.min(20, Math.max(1, Number(args.limit) || 8));

  const files = collectAllowedFiles(realRoot);
  if (!query) {
    return JSON.stringify({
      root: path.basename(realRoot),
      totalIndexedFiles: files.length,
      matches: files
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, limit)
        .map((f) => ({ path: f.relPath, size: f.size })),
    });
  }

  const lowerQuery = query.toLowerCase();
  const terms = lowerQuery.split(/\s+/).filter(Boolean);
  const scored = [];

  for (const file of files) {
    const relLower = file.relPath.toLowerCase();
    let score = 0;

    if (relLower.includes(lowerQuery)) score += 6;
    for (const term of terms) {
      if (relLower.includes(term)) score += 2;
    }

    let snippet = '';
    if (file.size <= MAX_READ_BYTES) {
      try {
        const text = fs.readFileSync(file.absPath, 'utf8');
        const textLower = text.toLowerCase();
        const exactIdx = textLower.indexOf(lowerQuery);
        if (exactIdx !== -1) {
          score += 5;
          const start = Math.max(0, exactIdx - 80);
          const end = Math.min(text.length, exactIdx + lowerQuery.length + 140);
          snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
        } else {
          let firstTermIdx = -1;
          for (const term of terms) {
            const idx = textLower.indexOf(term);
            if (idx !== -1) {
              score += 1;
              if (firstTermIdx === -1) firstTermIdx = idx;
            }
          }
          if (firstTermIdx !== -1) {
            const start = Math.max(0, firstTermIdx - 60);
            const end = Math.min(text.length, firstTermIdx + 160);
            snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
          }
        }
      } catch {
        // Ignore unreadable individual note
      }
    }

    if (score > 0) {
      scored.push({
        path: file.relPath,
        score,
        snippet: snippet || '(filename match)',
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  return JSON.stringify({
    query,
    totalIndexedFiles: files.length,
    matches: scored.slice(0, limit).map(({ path: p, snippet }) => ({
      path: p,
      snippet,
    })),
  });
}

export async function executeReadNote(args = {}, context = {}) {
  const realRoot = resolveAllowlistedRoot(context.notesFolderPath);
  const requestedPath = typeof args.path === 'string' ? args.path.trim() : '';
  if (!requestedPath) {
    return JSON.stringify({ error: 'Missing required "path" argument.' });
  }

  const realTarget = assertPathInsideRoot(realRoot, requestedPath);
  const stat = fs.statSync(realTarget);
  if (!stat.isFile()) {
    throw new Error('Requested path is not a file.');
  }

  const ext = path.extname(realTarget).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported note file extension "${ext || '(none)'}". Allowed: .md, .txt, .csv, .json.`);
  }

  const rawContent = fs.readFileSync(realTarget, 'utf8');
  return JSON.stringify({
    path: path.relative(realRoot, realTarget),
    content: rawContent,
  });
}
