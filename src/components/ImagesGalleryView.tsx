import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  Image as ImageIcon,
  Menu,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  GeneratedImageRecord,
  ImageStudioStatus,
  KoraSettings,
} from '../types';

interface ImagesGalleryViewProps {
  settings: KoraSettings;
  status: ImageStudioStatus | null;
  sidebarCollapsed: boolean;
  onOpenMobileSidebar: () => void;
  onOpenImageSettings: () => void;
  onStartGenerating: () => void;
  onEditInChat: (image: GeneratedImageRecord) => void;
  onRefreshStatus: () => void;
}

export function ImagesGalleryView({
  settings,
  status,
  sidebarCollapsed,
  onOpenMobileSidebar,
  onOpenImageSettings,
  onStartGenerating,
  onEditInChat,
  onRefreshStatus,
}: ImagesGalleryViewProps) {
  const [images, setImages] = useState<GeneratedImageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [lightboxImage, setLightboxImage] = useState<GeneratedImageRecord | null>(
    null
  );

  const loadImages = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const qs = q.trim() ? `?search=${encodeURIComponent(q.trim())}` : '';
      const res = await fetch(`/api/images${qs}`);
      if (res.ok) {
        const data = (await res.json()) as { images?: GeneratedImageRecord[] };
        if (Array.isArray(data.images)) {
          setImages(data.images);
        }
      }
    } catch {
      // Ignore transient errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadImages(search);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadImages, search]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightboxImage]);

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/images/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setImages((prev) => prev.filter((item) => item.id !== id));
        if (lightboxImage?.id === id) {
          setLightboxImage(null);
        }
      }
    } catch {
      // Ignore error
    }
  };

  const showSetupBanner =
    status !== null && !status.mfluxInstalled && !status.geminiConfigured;

  return (
    <main className="main-area gallery-main">
      <header className="top-bar gallery-header">
        <div className="top-bar-left">
          {sidebarCollapsed && (
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={onOpenMobileSidebar}
              aria-label="Open sidebar"
              title="Open sidebar"
            >
              <Menu size={20} />
            </button>
          )}
          <div className="gallery-title-group">
            <ImageIcon size={18} />
            <h1 className="gallery-title">Image Studio</h1>
            <span className="gallery-count">{images.length}</span>
          </div>
        </div>

        <div className="gallery-header-actions">
          <div className="gallery-search-wrap">
            <Search size={14} className="gallery-search-icon" />
            <input
              type="text"
              className="gallery-search-input"
              placeholder="Search prompts or models…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search generated images"
            />
            {search && (
              <button
                type="button"
                className="gallery-search-clear"
                onClick={() => setSearch('')}
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            className="gallery-btn secondary"
            onClick={onOpenImageSettings}
            title="Image Studio settings"
          >
            <Settings size={14} />
            <span>Settings</span>
          </button>

          <button
            type="button"
            className="gallery-btn primary"
            onClick={onStartGenerating}
          >
            <Sparkles size={14} />
            <span>New Image</span>
          </button>
        </div>
      </header>

      <div className="gallery-scroll">
        <div className="gallery-container">
          {showSetupBanner && (
            <div className="gallery-setup-card" role="status">
              <div className="gallery-setup-head">
                <AlertCircle size={18} />
                <div>
                  <div className="gallery-setup-title">
                    Local mflux runtime not detected
                  </div>
                  <div className="gallery-setup-sub">
                    Detected {status.totalRamGb} GB memory
                    {status.isAppleSilicon ? ' (Apple Silicon)' : ''}. Install{' '}
                    <code>mflux</code> for 100% offline image generation, or configure
                    BYOK Gemini Nano Banana 3 in Settings.
                  </div>
                </div>
              </div>
              <pre className="gallery-setup-code">
                <code>uv tool install mflux</code>
              </pre>
              <div className="gallery-setup-actions">
                <button
                  type="button"
                  className="gallery-btn secondary"
                  onClick={onRefreshStatus}
                >
                  Re-check Local Runtime
                </button>
                <button
                  type="button"
                  className="gallery-btn secondary"
                  onClick={onOpenImageSettings}
                >
                  Open Image Settings
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="gallery-empty">Loading images…</div>
          ) : images.length === 0 ? (
            <div className="gallery-empty-state">
              <ImageIcon size={34} />
              <h2>
                {search ? 'No matching images found' : 'No generated images yet'}
              </h2>
              <p>
                Switch to <strong>Image</strong> mode in the prompt bar to generate and
                iteratively edit images locally on your Mac using{' '}
                <code>{settings.imageModel}</code>.
              </p>
              <button
                type="button"
                className="gallery-btn primary"
                onClick={onStartGenerating}
              >
                <Sparkles size={14} />
                <span>Create First Image</span>
              </button>
            </div>
          ) : (
            <div className="gallery-grid">
              {images.map((item) => (
                <article key={item.id} className="gallery-card">
                  <button
                    type="button"
                    className="gallery-card-thumb-btn"
                    onClick={() => setLightboxImage(item)}
                    title={item.prompt}
                  >
                    <img
                      src={item.url}
                      alt={item.prompt}
                      className="gallery-card-img"
                      loading="lazy"
                    />
                    <span className="gallery-card-badge">
                      {item.provider === 'gemini-api' ? 'Gemini' : item.model}
                    </span>
                  </button>

                  <div className="gallery-card-body">
                    <p className="gallery-card-prompt" title={item.prompt}>
                      {item.prompt}
                    </p>
                    <div className="gallery-card-meta">
                      <span>
                        {item.width}×{item.height}
                      </span>
                      {item.parentImageId && <span>Edited</span>}
                    </div>
                    <div className="gallery-card-actions">
                      <button
                        type="button"
                        className="gallery-icon-btn"
                        onClick={() => onEditInChat(item)}
                        title="Edit in chat"
                        aria-label="Edit image in chat"
                      >
                        <Wand2 size={14} />
                        <span>Edit</span>
                      </button>
                      <a
                        href={`${item.url}?download=1`}
                        download={`kora-${item.id}.png`}
                        className="gallery-icon-btn"
                        title="Download PNG"
                        aria-label="Download PNG"
                      >
                        <Download size={14} />
                      </a>
                      <button
                        type="button"
                        className="gallery-icon-btn delete"
                        onClick={() => {
                          void handleDelete(item.id);
                        }}
                        title="Delete image"
                        aria-label="Delete image"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      {lightboxImage && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Generated image preview"
          onClick={() => setLightboxImage(null)}
        >
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setLightboxImage(null)}
              aria-label="Close preview"
            >
              <X size={20} />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.prompt}
              className="lightbox-img"
            />
            <div className="lightbox-caption">
              {lightboxImage.prompt} — {lightboxImage.model} ({lightboxImage.width}×
              {lightboxImage.height}
              {lightboxImage.seed !== null && lightboxImage.seed !== undefined
                ? ` · seed ${lightboxImage.seed}`
                : ''}
              )
            </div>
            <div className="gallery-lightbox-actions">
              <button
                type="button"
                className="gallery-btn secondary"
                onClick={() => {
                  const target = lightboxImage;
                  setLightboxImage(null);
                  onEditInChat(target);
                }}
              >
                <Wand2 size={14} />
                <span>Edit in Chat</span>
              </button>
              <a
                href={`${lightboxImage.url}?download=1`}
                download={`kora-${lightboxImage.id}.png`}
                className="gallery-btn primary"
              >
                <Download size={14} />
                <span>Download PNG</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
