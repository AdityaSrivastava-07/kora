import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import Database from 'better-sqlite3';

const execFileAsync = promisify(execFile);

const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'utf8');

function escapeYamlString(value) {
  return `"${String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

export function formatConversationAsMarkdown(chat) {
  const title = chat.title || 'Untitled Chat';
  const model = chat.model || 'unknown';
  const createdIso = new Date(chat.createdAt || Date.now()).toISOString();
  const lines = [
    '---',
    `title: ${escapeYamlString(title)}`,
    `model: ${escapeYamlString(model)}`,
    `created_at: ${createdIso}`,
    'exported_from: Kora',
    '---',
    '',
    `# ${title}`,
    '',
  ];

  const messages = Array.isArray(chat.messages) ? chat.messages : [];
  for (const msg of messages) {
    const roleLabel = msg.role === 'user' ? 'User' : 'Assistant';
    lines.push(`## ${roleLabel}`);
    lines.push('');

    if (msg.content && msg.content.trim()) {
      lines.push(msg.content.trimEnd());
      lines.push('');
    }

    if (msg.generatedImage) {
      const gi = msg.generatedImage;
      lines.push(`> **Generated Image** (${gi.model || 'local'}, ${gi.width || '?'}×${gi.height || '?'})`);
      lines.push(`> Prompt: ${gi.prompt || ''}`);
      if (gi.enhancedPrompt) {
        lines.push(`> Enhanced Prompt: ${gi.enhancedPrompt}`);
      }
      if (gi.seed !== null && gi.seed !== undefined) {
        lines.push(`> Seed: ${gi.seed}`);
      }
      lines.push('');
    }

    if (Array.isArray(msg.sources) && msg.sources.length > 0) {
      lines.push('**Sources:**');
      for (const src of msg.sources) {
        const section = src.section ? ` — ${src.section}` : '';
        lines.push(`- \`${src.filename || 'document'}\`${section}`);
      }
      lines.push('');
    }

    lines.push('---');
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function slugifyFilename(title) {
  const slug = String(title || 'chat')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'chat';
}

function copyDirExcludingTmp(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'tmp') continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirExcludingTmp(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export async function createFullBackupZip({
  dbHandle,
  dataDir,
  includeSecrets = false,
}) {
  const today = new Date().toISOString().slice(0, 10);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kora-full-backup-'));
  const stagingRoot = path.join(workDir, `kora-backup-${today}`);
  const zipPath = path.join(workDir, `kora-backup-${today}.zip`);

  try {
    fs.mkdirSync(stagingRoot, { recursive: true });

    // Safely checkpoint WAL before creating a consistent VACUUM INTO snapshot
    try {
      dbHandle.db.pragma('wal_checkpoint(PASSIVE)');
    } catch {
      // Proceed to VACUUM INTO even if checkpoint is busy
    }

    const dbSnapshotPath = path.join(stagingRoot, 'kora.db');
    dbHandle.createVacuumBackup(dbSnapshotPath);

    if (!includeSecrets) {
      const snapDb = new Database(dbSnapshotPath);
      try {
        snapDb.prepare("DELETE FROM settings WHERE key = 'geminiApiKey'").run();
      } catch {
        // Ignore if settings table is missing
      } finally {
        snapDb.close();
      }
    }

    const srcImagesDir = path.join(dataDir, 'images');
    if (fs.existsSync(srcImagesDir)) {
      copyDirExcludingTmp(srcImagesDir, path.join(stagingRoot, 'images'));
    }

    const manifest = {
      exportedAt: new Date().toISOString(),
      includeSecrets: Boolean(includeSecrets),
      format: 'kora-backup-v1',
    };
    fs.writeFileSync(
      path.join(stagingRoot, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );

    if (fs.existsSync('/usr/bin/ditto')) {
      await execFileAsync(
        '/usr/bin/ditto',
        ['-c', '-k', '--sequesterRsrc', '--keepParent', stagingRoot, zipPath],
        { timeout: 120_000 }
      );
    } else {
      await execFileAsync(
        '/usr/bin/zip',
        ['-r', zipPath, path.basename(stagingRoot)],
        { cwd: workDir, timeout: 120_000 }
      );
    }

    const filename = `kora-backup-${today}.zip`;
    return {
      zipPath,
      filename,
      cleanup: () => {
        try {
          fs.rmSync(workDir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors
        }
      },
    };
  } catch (err) {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

export async function validateAndRestoreBackupZip({
  zipBuffer,
  dataDir,
  dbHandle,
}) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new Error('Invalid or empty backup archive.');
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kora-restore-'));
  const uploadedZip = path.join(workDir, 'upload.zip');
  const extractDir = path.join(workDir, 'extracted');

  try {
    fs.writeFileSync(uploadedZip, zipBuffer);

    // Inspect archive entries before extraction to guard against zip-slip
    const { stdout: listOut } = await execFileAsync(
      '/usr/bin/unzip',
      ['-Z1', uploadedZip],
      { timeout: 30_000 }
    );
    const entries = listOut
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (entries.length === 0) {
      throw new Error('Backup archive is empty.');
    }

    for (const entry of entries) {
      if (
        entry.startsWith('/') ||
        entry.startsWith('\\') ||
        entry.split(/[\\/]+/).includes('..')
      ) {
        throw new Error(`Unsafe path detected in archive: ${entry}`);
      }
    }

    fs.mkdirSync(extractDir, { recursive: true });
    await execFileAsync(
      '/usr/bin/unzip',
      ['-q', '-o', uploadedZip, '-d', extractDir],
      { timeout: 120_000 }
    );

    // Locate kora.db at root or one folder deep (e.g., kora-backup-YYYY-MM-DD/kora.db)
    let sourceRoot = null;
    if (fs.existsSync(path.join(extractDir, 'kora.db'))) {
      sourceRoot = extractDir;
    } else {
      for (const child of fs.readdirSync(extractDir, { withFileTypes: true })) {
        if (child.isDirectory() && child.name !== '__MACOSX') {
          const candidateDb = path.join(extractDir, child.name, 'kora.db');
          if (fs.existsSync(candidateDb)) {
            sourceRoot = path.join(extractDir, child.name);
            break;
          }
        }
      }
    }

    if (!sourceRoot) {
      throw new Error('Backup archive does not contain kora.db.');
    }

    const candidateDbPath = path.join(sourceRoot, 'kora.db');
    const realExtract = fs.realpathSync(extractDir);
    const realCandidateDb = fs.realpathSync(candidateDbPath);
    if (!realCandidateDb.startsWith(`${realExtract}${path.sep}`)) {
      throw new Error('Archive kora.db resolves outside extraction directory.');
    }

    // Verify SQLite magic header bytes
    const fd = fs.openSync(realCandidateDb, 'r');
    const header = Buffer.alloc(16);
    try {
      fs.readSync(fd, header, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (!header.equals(SQLITE_MAGIC)) {
      throw new Error('Archive kora.db is not a valid SQLite database.');
    }

    // Snapshot existing KORA_DATA_DIR before swapping
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDirPath = `${path.resolve(dataDir)}.bak-${stamp}`;
    fs.cpSync(dataDir, backupDirPath, { recursive: true });

    // Checkpoint and close current DB handle before overwriting kora.db
    try {
      dbHandle.db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // Ignore
    }

    const targetDb = path.join(dataDir, 'kora.db');
    fs.copyFileSync(realCandidateDb, `${targetDb}.restored-${crypto.randomUUID().slice(0, 8)}`);

    // Copy directly over active db files after removing stale WAL/SHM
    const tempSwap = `${targetDb}.swap`;
    fs.copyFileSync(realCandidateDb, tempSwap);
    try {
      dbHandle.db.close();
    } catch {
      // Ignore if already closed
    }
    for (const suffix of ['-wal', '-shm']) {
      const p = `${targetDb}${suffix}`;
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    fs.renameSync(tempSwap, targetDb);

    // Clean any temporary .restored-* file
    for (const f of fs.readdirSync(dataDir)) {
      if (f.startsWith('kora.db.restored-')) {
        try {
          fs.unlinkSync(path.join(dataDir, f));
        } catch {
          // Ignore
        }
      }
    }

    const srcImages = path.join(sourceRoot, 'images');
    if (fs.existsSync(srcImages)) {
      const destImages = path.join(dataDir, 'images');
      fs.mkdirSync(destImages, { recursive: true });
      copyDirExcludingTmp(srcImages, destImages);
    }

    return {
      ok: true,
      backupDir: backupDirPath,
      relaunchRequired: true,
      message: `Backup restored safely. Previous data saved to ${path.basename(backupDirPath)}. Please relaunch Kora to reload the database.`,
    };
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // Ignore
    }
  }
}
