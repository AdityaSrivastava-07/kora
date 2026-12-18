import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Search, X } from 'lucide-react';
import { DOC_GUIDES } from '../data/docsData';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
}

interface SearchHit {
  slug: string;
  guideTitle: string;
  sectionId?: string;
  sectionHeading?: string;
  excerpt: string;
}

export function SearchModal({ open, onClose }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return DOC_GUIDES.map((g) => ({
        slug: g.slug,
        guideTitle: g.title,
        excerpt: g.summary,
      }));
    }

    const hits: SearchHit[] = [];
    for (const guide of DOC_GUIDES) {
      if (
        guide.title.toLowerCase().includes(q) ||
        guide.summary.toLowerCase().includes(q)
      ) {
        hits.push({
          slug: guide.slug,
          guideTitle: guide.title,
          excerpt: guide.summary,
        });
      }

      for (const sec of guide.sections) {
        const textPool = sec.blocks
          .map((b) => {
            if (b.type === 'paragraph' || b.type === 'callout') return b.text;
            if (b.type === 'list') return b.items.join(' ');
            if (b.type === 'code') return b.code;
            if (b.type === 'table') return b.rows.flat().join(' ');
            return '';
          })
          .join(' ');

        if (
          sec.heading.toLowerCase().includes(q) ||
          textPool.toLowerCase().includes(q)
        ) {
          const matchIdx = textPool.toLowerCase().indexOf(q);
          const snippetStart = matchIdx > 40 ? matchIdx - 40 : 0;
          const excerpt =
            matchIdx >= 0
              ? textPool.slice(snippetStart, snippetStart + 130).trim()
              : guide.summary;
          hits.push({
            slug: guide.slug,
            guideTitle: guide.title,
            sectionId: sec.id,
            sectionHeading: sec.heading,
            excerpt,
          });
        }
      }
    }
    return hits.slice(0, 12);
  }, [query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [results.length]);

  const openHit = (hit: SearchHit) => {
    onClose();
    navigate(`/docs/${hit.slug}`, { state: { scrollToId: hit.sectionId } });
  };

  if (!open) return null;

  return (
    <div className="site-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="site-search-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Search documentation"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="site-search-input-row">
          <Search size={16} className="site-search-icon" />
          <input
            ref={inputRef}
            type="text"
            className="site-search-input"
            placeholder="Search Kora docs (e.g. Gatekeeper, Hybrid RAG, MCP, Whisper)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  results.length === 0 ? 0 : (prev + 1) % results.length
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  results.length === 0
                    ? 0
                    : (prev - 1 + results.length) % results.length
                );
              } else if (e.key === 'Enter' && results[activeIndex]) {
                e.preventDefault();
                openHit(results[activeIndex]);
              }
            }}
          />
          <button
            type="button"
            className="site-icon-btn"
            onClick={onClose}
            aria-label="Close search"
          >
            <X size={16} />
          </button>
        </div>

        <div className="site-search-results" role="listbox">
          {results.length === 0 ? (
            <div className="site-search-empty">
              No documentation matches found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            results.map((hit, idx) => (
              <button
                key={`${hit.slug}-${hit.sectionId || 'root'}-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`site-search-hit ${idx === activeIndex ? 'active' : ''}`}
                onClick={() => openHit(hit)}
                onMouseEnter={() => setActiveIndex(idx)}
              >
                <FileText size={15} className="site-search-hit-icon" />
                <div className="site-search-hit-body">
                  <div className="site-search-hit-title">
                    <span>{hit.guideTitle}</span>
                    {hit.sectionHeading && (
                      <span className="site-search-hit-sec">
                        / {hit.sectionHeading}
                      </span>
                    )}
                  </div>
                  <div className="site-search-hit-excerpt">{hit.excerpt}</div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
