import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, X } from 'lucide-react';
import type { UpdateCheckResponse } from '../types';

interface UpdateModalProps {
  open: boolean;
  updateInfo: UpdateCheckResponse | null;
  onClose: () => void;
}

export function UpdateModal({ open, updateInfo, onClose }: UpdateModalProps) {
  const [copiedCmd, setCopiedCmd] = useState(false);

  if (!open || !updateInfo || !updateInfo.latestVersion) return null;

  const verifyCmd = `shasum -a 256 ~/Downloads/Kora-${updateInfo.latestVersion}-*.dmg`;

  const handleCopyVerify = async () => {
    try {
      await navigator.clipboard.writeText(verifyCmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-modal-title"
      onClick={onClose}
    >
      <div
        className="settings-modal"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-modal-header">
          <div>
            <h2 id="update-modal-title" className="settings-modal-title">
              Update Available · v{updateInfo.latestVersion}
            </h2>
            <p className="settings-helper" style={{ marginTop: 2 }}>
              Installed: v{updateInfo.currentVersion}
              {updateInfo.publishedAt
                ? ` · Released ${new Date(updateInfo.publishedAt).toLocaleDateString()}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close update modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="settings-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {Array.isArray(updateInfo.notesSummary) && updateInfo.notesSummary.length > 0 && (
            <ul className="update-notes-list">
              {updateInfo.notesSummary.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}

          <div className="training-download-group" style={{ flexWrap: 'wrap' }}>
            {updateInfo.dmgUrl && (
              <a
                href={updateInfo.dmgUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="training-btn"
              >
                <Download size={14} />
                <span>Download .dmg</span>
              </a>
            )}
            {updateInfo.zipUrl && (
              <a
                href={updateInfo.zipUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="training-btn secondary"
              >
                <Download size={14} />
                <span>Download .zip</span>
              </a>
            )}
            {updateInfo.checksumsUrl && (
              <a
                href={updateInfo.checksumsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="training-btn secondary"
              >
                <ExternalLink size={14} />
                <span>SHA256SUMS.txt</span>
              </a>
            )}
            {!updateInfo.dmgUrl && !updateInfo.zipUrl && updateInfo.releaseUrl && (
              <a
                href={updateInfo.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="training-btn"
              >
                <ExternalLink size={14} />
                <span>Open Release Page</span>
              </a>
            )}
          </div>

          <div className="settings-field">
            <span className="settings-helper">Verify checksum after download:</span>
            <div className="wizard-cmd-row" style={{ marginTop: 4 }}>
              <code>{verifyCmd}</code>
              <button
                type="button"
                className="wizard-copy-btn"
                onClick={() => void handleCopyVerify()}
                aria-label="Copy checksum command"
              >
                {copiedCmd ? <Check size={13} /> : <Copy size={13} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
