import { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, X } from 'lucide-react';
import { useReleaseContext } from '../config/release';

function CopyCmdButton({ command, label }: { command: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="download-toast-cmd-row">
      {label && <span className="download-toast-cmd-label">{label}</span>}
      <code className="download-toast-code">{command}</code>
      <button
        type="button"
        className="download-toast-copy"
        onClick={() => void handleCopy()}
        aria-label={`Copy ${command}`}
        title="Copy command"
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </button>
    </div>
  );
}

export function DownloadHelperToast() {
  const { release, activeDownload, notifyDownload, dismissDownload } = useReleaseContext();

  useEffect(() => {
    if (!activeDownload) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissDownload();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDownload, dismissDownload]);

  if (!activeDownload) return null;

  const checksumCommand = `shasum -a 256 ~/Downloads/${activeDownload.filename}`;
  const isDmg = activeDownload.kind === 'dmg';

  return (
    <aside
      className="download-toast"
      role="status"
      aria-live="polite"
      aria-label="Download setup helper"
    >
      <div className="download-toast-head">
        <div className="download-toast-title">
          <Download size={15} />
          <span>
            Downloading <code>{activeDownload.filename}</code>…
          </span>
        </div>
        <button
          type="button"
          className="download-toast-close"
          onClick={dismissDownload}
          aria-label="Dismiss download helper"
        >
          <X size={15} />
        </button>
      </div>

      <ol className="download-toast-steps">
        <li>
          <span>
            Drag <strong>Kora.app</strong> into <code>/Applications</code>
          </span>
        </li>
        <li>
          <span>Clear Gatekeeper quarantine:</span>
          <CopyCmdButton command="xattr -cr /Applications/Kora.app" />
        </li>
        <li>
          <span>Pull a starter model:</span>
          <CopyCmdButton command="ollama pull gemma4:e4b" />
        </li>
      </ol>

      <div className="download-toast-verify">
        <CopyCmdButton label="Verify checksum:" command={checksumCommand} />
      </div>

      <div className="download-toast-fallback">
        <span>Download didn&apos;t start?</span>{' '}
        {isDmg ? (
          <a
            href={release.zipUrl}
            rel="noopener"
            onClick={() => notifyDownload('zip')}
          >
            Try .zip
          </a>
        ) : (
          <a
            href={release.dmgUrl}
            rel="noopener"
            onClick={() => notifyDownload('dmg')}
          >
            Try .dmg
          </a>
        )}{' '}
        <span>or open</span>{' '}
        <a href={release.releasesPageUrl} target="_blank" rel="noreferrer">
          GitHub Releases <ExternalLink size={11} />
        </a>
        <span>.</span>
      </div>
    </aside>
  );
}
