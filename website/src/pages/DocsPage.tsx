import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Info,
  Menu,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatedContent } from '../components/AnimatedContent';
import { CodeBlock } from '../components/CodeBlock';
import { ScrollReveal, refreshScrollReveal } from '../components/ScrollReveal';
import { DOC_GUIDES, type DocBlock } from '../data/docsData';

function renderBlock(block: DocBlock, key: number) {
  switch (block.type) {
    case 'paragraph':
      return (
        <p key={key} className="doc-paragraph">
          {block.text}
        </p>
      );
    case 'list':
      return block.ordered ? (
        <ol key={key} className="doc-list">
          {block.items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ol>
      ) : (
        <ul key={key} className="doc-list">
          {block.items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      );
    case 'code':
      return (
        <CodeBlock
          key={key}
          code={block.code}
          language={block.language}
          label={block.label}
        />
      );
    case 'table':
      return (
        <div key={key} className="doc-table-wrap">
          <table className="doc-table">
            <thead>
              <tr>
                {block.headers.map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'callout':
      return (
        <div key={key} className={`doc-callout tone-${block.tone}`}>
          <div className="doc-callout-icon">
            {block.tone === 'warning' ? (
              <AlertCircle size={16} />
            ) : block.tone === 'tip' ? (
              <Sparkles size={16} />
            ) : (
              <Info size={16} />
            )}
          </div>
          <div className="doc-callout-body">
            <strong>{block.title}</strong>
            <p>{block.text}</p>
          </div>
        </div>
      );
  }
}

export function DocsPage() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const guideIdx = Math.max(
    0,
    DOC_GUIDES.findIndex((g) => g.slug === slug)
  );
  const guide = DOC_GUIDES[guideIdx] || DOC_GUIDES[0];
  const prevGuide = guideIdx > 0 ? DOC_GUIDES[guideIdx - 1] : null;
  const nextGuide = guideIdx < DOC_GUIDES.length - 1 ? DOC_GUIDES[guideIdx + 1] : null;

  useEffect(() => {
    setDrawerOpen(false);
    const state = location.state as { scrollToId?: string } | null;
    if (state?.scrollToId) {
      window.setTimeout(() => {
        document.getElementById(state.scrollToId!)?.scrollIntoView({ behavior: 'smooth' });
        refreshScrollReveal();
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
      refreshScrollReveal();
    }
  }, [guide.slug, location.state]);

  return (
    <div className="site-container docs-shell">
      <div className="docs-mobile-bar">
        <button
          type="button"
          className="btn-secondary docs-mobile-toggle"
          onClick={() => setDrawerOpen((p) => !p)}
        >
          {drawerOpen ? <X size={15} /> : <Menu size={15} />}
          <span>All Guides ({DOC_GUIDES.length})</span>
        </button>
        <span className="docs-mobile-current">{guide.title}</span>
      </div>

      <aside className={`docs-sidebar ${drawerOpen ? 'open' : ''}`} aria-label="Documentation guides">
        <div className="docs-sidebar-heading">Documentation</div>
        <nav className="docs-nav-list">
          {DOC_GUIDES.map((item, idx) => (
            <Link
              key={item.slug}
              to={`/docs/${item.slug}`}
              className={`docs-nav-item ${item.slug === guide.slug ? 'active' : ''}`}
            >
              <span className="docs-nav-num">{String(idx + 1).padStart(2, '0')}</span>
              <span>{item.title}</span>
            </Link>
          ))}
        </nav>
      </aside>

      <article className="docs-article">
        <div className="docs-article-header">
          <span className="section-eyebrow">{guide.category}</span>
          <ScrollReveal as="h1" key={`doc-h1-${guide.slug}`}>
            {guide.title}
          </ScrollReveal>
          <p className="docs-article-summary">{guide.summary}</p>
        </div>

        <div className="docs-article-content">
          {guide.sections.map((section) => (
            <section key={section.id} id={section.id} className="doc-section">
              <ScrollReveal as="h2" key={`doc-h2-${guide.slug}-${section.id}`}>
                {section.heading}
              </ScrollReveal>
              <AnimatedContent
                key={`doc-body-${guide.slug}-${section.id}`}
                distance={48}
                duration={0.75}
                ease="power3.out"
                blur={0}
                stagger={0.08}
                threshold={0.1}
              >
                {section.blocks.map((block, bIdx) => renderBlock(block, bIdx))}
              </AnimatedContent>
            </section>
          ))}
        </div>

        <nav className="docs-pager" aria-label="Previous and Next guides">
          {prevGuide ? (
            <Link to={`/docs/${prevGuide.slug}`} className="docs-pager-card prev">
              <span className="docs-pager-dir">
                <ChevronLeft size={14} /> Previous
              </span>
              <span className="docs-pager-title">{prevGuide.title}</span>
            </Link>
          ) : (
            <div />
          )}

          {nextGuide ? (
            <Link to={`/docs/${nextGuide.slug}`} className="docs-pager-card next">
              <span className="docs-pager-dir">
                Next <ChevronRight size={14} />
              </span>
              <span className="docs-pager-title">{nextGuide.title}</span>
            </Link>
          ) : (
            <div />
          )}
        </nav>
      </article>

      <aside className="docs-toc" aria-label="On this page">
        <div className="docs-toc-heading">On this page</div>
        <div className="docs-toc-list">
          {guide.sections.map((sec) => (
            <button
              key={sec.id}
              type="button"
              className="docs-toc-link"
              onClick={() => {
                document.getElementById(sec.id)?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              {sec.heading}
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
