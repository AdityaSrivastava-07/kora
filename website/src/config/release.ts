import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export type DownloadAssetKind = 'dmg' | 'zip';

export interface ReleaseInfo {
  tag: string;
  dmgName: string;
  zipName: string;
  dmgUrl: string;
  zipUrl: string;
  checksumsUrl: string;
  releasesPageUrl: string;
  dmgSizeLabel: string | null;
  zipSizeLabel: string | null;
  publishedAt: string | null;
  downloadCount: number | null;
  isLive: boolean;
}

export const RELEASE_REPO = 'AdityaSrivastava-07/kora';

export const DEFAULT_RELEASE: ReleaseInfo = {
  tag: 'v1.0.0',
  dmgName: 'Kora-v1.0.0-arm64.dmg',
  zipName: 'Kora-v1.0.0-arm64.zip',
  dmgUrl: `https://github.com/${RELEASE_REPO}/releases/download/v1.0.0/Kora-v1.0.0-arm64.dmg`,
  zipUrl: `https://github.com/${RELEASE_REPO}/releases/download/v1.0.0/Kora-v1.0.0-arm64.zip`,
  checksumsUrl: `https://github.com/${RELEASE_REPO}/releases/download/v1.0.0/SHA256SUMS.txt`,
  releasesPageUrl: `https://github.com/${RELEASE_REPO}/releases/latest`,
  dmgSizeLabel: null,
  zipSizeLabel: null,
  publishedAt: null,
  downloadCount: null,
  isLive: false,
};

const CACHE_KEY = 'kora-latest-release-cache-v1';
const CACHE_TTL_MS = 10 * 60 * 1000;

interface CachedReleasePayload {
  fetchedAt: number;
  data: ReleaseInfo;
}

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
  download_count?: number;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubAsset[];
}

function formatMegabytes(bytes: number | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatPublishedDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function readCachedRelease(): ReleaseInfo | null {
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedReleasePayload;
    if (
      !parsed ||
      typeof parsed.fetchedAt !== 'number' ||
      Date.now() - parsed.fetchedAt > CACHE_TTL_MS ||
      !parsed.data?.dmgUrl
    ) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCachedRelease(data: ReleaseInfo): void {
  try {
    const payload: CachedReleasePayload = {
      fetchedAt: Date.now(),
      data,
    };
    window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

let inFlightFetch: Promise<ReleaseInfo> | null = null;

async function fetchLatestReleaseFromGitHub(): Promise<ReleaseInfo> {
  const cached = readCachedRelease();
  if (cached) return cached;

  if (inFlightFetch) return inFlightFetch;

  inFlightFetch = (async () => {
    try {
      const response = await fetch(
        `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`,
        {
          headers: {
            Accept: 'application/vnd.github+json',
          },
        }
      );

      if (!response.ok) {
        return DEFAULT_RELEASE;
      }

      const json = (await response.json()) as GitHubReleaseResponse;
      const assets = Array.isArray(json.assets) ? json.assets : [];

      const dmgAsset = assets.find((a) => a.name?.toLowerCase().endsWith('.dmg'));
      const zipAsset = assets.find((a) => a.name?.toLowerCase().endsWith('.zip'));
      const checksumAsset = assets.find(
        (a) => a.name === 'SHA256SUMS.txt' || a.name?.toLowerCase().includes('sha256')
      );

      const tag = json.tag_name?.trim() || DEFAULT_RELEASE.tag;
      const totalDownloads = [dmgAsset?.download_count, zipAsset?.download_count].reduce<number>(
        (acc, count) => acc + (typeof count === 'number' ? count : 0),
        0
      );

      const resolved: ReleaseInfo = {
        tag,
        dmgName: dmgAsset?.name || `Kora-${tag}-arm64.dmg`,
        zipName: zipAsset?.name || `Kora-${tag}-arm64.zip`,
        dmgUrl: dmgAsset?.browser_download_url || DEFAULT_RELEASE.dmgUrl,
        zipUrl: zipAsset?.browser_download_url || DEFAULT_RELEASE.zipUrl,
        checksumsUrl: checksumAsset?.browser_download_url || DEFAULT_RELEASE.checksumsUrl,
        releasesPageUrl: json.html_url || DEFAULT_RELEASE.releasesPageUrl,
        dmgSizeLabel: formatMegabytes(dmgAsset?.size),
        zipSizeLabel: formatMegabytes(zipAsset?.size),
        publishedAt: formatPublishedDate(json.published_at),
        downloadCount: totalDownloads > 0 ? totalDownloads : null,
        isLive: Boolean(dmgAsset?.browser_download_url || zipAsset?.browser_download_url),
      };

      writeCachedRelease(resolved);
      return resolved;
    } catch {
      return DEFAULT_RELEASE;
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}

export function useLatestRelease(): ReleaseInfo {
  const [release, setRelease] = useState<ReleaseInfo>(() => readCachedRelease() ?? DEFAULT_RELEASE);

  useEffect(() => {
    let active = true;
    void fetchLatestReleaseFromGitHub().then((next) => {
      if (active) {
        setRelease(next);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return release;
}

export interface ActiveDownloadPrompt {
  kind: DownloadAssetKind;
  filename: string;
  triggeredAt: number;
}

interface ReleaseContextValue {
  release: ReleaseInfo;
  activeDownload: ActiveDownloadPrompt | null;
  notifyDownload: (kind: DownloadAssetKind) => void;
  dismissDownload: () => void;
}

const ReleaseContext = createContext<ReleaseContextValue | null>(null);

export function ReleaseProvider({ children }: { children: ReactNode }) {
  const release = useLatestRelease();
  const [activeDownload, setActiveDownload] = useState<ActiveDownloadPrompt | null>(null);

  const notifyDownload = useCallback(
    (kind: DownloadAssetKind) => {
      const filename = kind === 'zip' ? release.zipName : release.dmgName;
      setActiveDownload({
        kind,
        filename,
        triggeredAt: Date.now(),
      });
    },
    [release.dmgName, release.zipName]
  );

  const dismissDownload = useCallback(() => {
    setActiveDownload(null);
  }, []);

  return createElement(
    ReleaseContext.Provider,
    { value: { release, activeDownload, notifyDownload, dismissDownload } },
    children
  );
}

export function useReleaseContext(): ReleaseContextValue {
  const ctx = useContext(ReleaseContext);
  if (!ctx) {
    throw new Error('useReleaseContext must be used inside ReleaseProvider');
  }
  return ctx;
}
