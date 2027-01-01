import fs from 'node:fs';
import path from 'node:path';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const GITHUB_RELEASES_URL =
  'https://api.github.com/repos/AdityaSrivastava-07/kora/releases/latest';

let cachedUpdateResult = null;
let cachedAtMs = 0;

export function readCurrentAppVersion(rootDir) {
  try {
    const pkgPath = path.join(rootDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (typeof pkg.version === 'string' && pkg.version.trim()) {
      return pkg.version.trim();
    }
  } catch {
    // Fall through
  }
  return '0.0.0';
}

export function parseSemver(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  const match =
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

export function compareSemver(aRaw, bRaw) {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) return 0;

  for (const field of ['major', 'minor', 'patch']) {
    if (a[field] !== b[field]) return a[field] > b[field] ? 1 : -1;
  }

  // No prerelease has higher precedence than a prerelease
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const ai = a.prerelease[i];
    const bi = b.prerelease[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const an = Number(ai);
      const bn = Number(bi);
      if (an !== bn) return an > bn ? 1 : -1;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ai !== bi) {
      return ai > bi ? 1 : -1;
    }
  }
  return 0;
}

function summarizeReleaseNotes(body) {
  if (typeof body !== 'string' || !body.trim()) return [];
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- ') || line.startsWith('* '))
    .map((line) => line.slice(2).trim())
    .filter(Boolean)
    .slice(0, 6);
}

export async function checkForUpdates({
  rootDir,
  force = false,
  fetchImpl = fetch,
  endpoint = GITHUB_RELEASES_URL,
  timeoutMs = 5000,
}) {
  const currentVersion = readCurrentAppVersion(rootDir);
  const now = Date.now();

  if (!force && cachedUpdateResult && now - cachedAtMs < CACHE_TTL_MS) {
    return {
      ...cachedUpdateResult,
      currentVersion,
      updateAvailable: cachedUpdateResult.latestVersion
        ? compareSemver(cachedUpdateResult.latestVersion, currentVersion) > 0
        : false,
      cached: true,
    };
  }

  try {
    const response = await fetchImpl(endpoint, {
      headers: {
        'User-Agent': `Kora/${currentVersion}`,
        Accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return {
        currentVersion,
        latestVersion: null,
        updateAvailable: false,
        offline: true,
        checkedAt: new Date(now).toISOString(),
        error: `GitHub returned HTTP ${response.status}`,
      };
    }

    const release = await response.json();
    const rawTag = typeof release?.tag_name === 'string' ? release.tag_name.trim() : '';
    const latestVersion = rawTag.replace(/^v/i, '') || null;
    const assets = Array.isArray(release?.assets) ? release.assets : [];

    const findAsset = (matcher) => {
      const hit = assets.find(
        (a) => typeof a?.name === 'string' && matcher(a.name.toLowerCase())
      );
      return hit && typeof hit.browser_download_url === 'string'
        ? hit.browser_download_url
        : null;
    };

    const result = {
      currentVersion,
      latestVersion,
      updateAvailable: latestVersion
        ? compareSemver(latestVersion, currentVersion) > 0
        : false,
      releaseUrl:
        typeof release?.html_url === 'string'
          ? release.html_url
          : 'https://github.com/AdityaSrivastava-07/kora/releases',
      notesSummary: summarizeReleaseNotes(release?.body),
      dmgUrl: findAsset((n) => n.endsWith('.dmg')),
      zipUrl: findAsset((n) => n.endsWith('.zip') && !n.includes('source')),
      checksumsUrl: findAsset((n) => n.includes('sha256sums')),
      publishedAt:
        typeof release?.published_at === 'string' ? release.published_at : null,
      checkedAt: new Date(now).toISOString(),
      offline: false,
    };

    cachedUpdateResult = result;
    cachedAtMs = now;
    return result;
  } catch (err) {
    return {
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      offline: true,
      checkedAt: new Date(now).toISOString(),
      error: err instanceof Error ? err.message : 'Unable to reach GitHub releases.',
    };
  }
}
