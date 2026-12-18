import { isValidElement, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy, Play } from 'lucide-react';
import {
  extractFencedBlocks,
  isPreviewableBlock,
} from '../utils/artifactPreview';

export interface PreviewTriggerInfo {
  messageId: string;
  blockIndex: number;
  language: string;
  code: string;
  isClosed: boolean;
}

interface MarkdownContentProps {
  content: string;
  messageId?: string;
  onPreviewCode?: (info: PreviewTriggerInfo) => void;
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function CodeBlock({
  language,
  codeText,
  canPreview,
  onPreview,
  children,
}: {
  language: string;
  codeText: string;
  canPreview: boolean;
  onPreview?: () => void;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText.replace(/\n$/, ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API fallback ignored if blocked
    }
  };

  return (
    <div className="code-block-wrapper">
      <div className="code-block-header">
        <span className="code-block-lang">{language || 'code'}</span>
        <div className="code-block-actions">
          {canPreview && onPreview && (
            <button
              type="button"
              className="code-copy-btn code-preview-btn"
              onClick={onPreview}
              aria-label="Preview artifact"
              title="Open live preview"
            >
              <Play size={12} />
              <span>Preview</span>
            </button>
          )}
          <button
            type="button"
            className="code-copy-btn"
            onClick={handleCopy}
            aria-label="Copy code"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
      <pre className="code-block-pre">{children}</pre>
    </div>
  );
}

export function MarkdownContent({
  content,
  messageId,
  onPreviewCode,
}: MarkdownContentProps) {
  const fencedBlocks = useMemo(() => extractFencedBlocks(content), [content]);
  let renderBlockCursor = 0;

  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre({ children }) {
            let language = '';
            if (isValidElement<{ className?: string }>(children)) {
              const match = /language-([^\s]+)/.exec(children.props.className || '');
              if (match) language = match[1];
            }
            const rawCode = extractText(children).replace(/\n$/, '');
            const matchedBlock = fencedBlocks[renderBlockCursor];
            const blockIndex = matchedBlock ? matchedBlock.index : renderBlockCursor;
            const isClosed = matchedBlock ? matchedBlock.isClosed : true;
            renderBlockCursor += 1;

            const effectiveLang = language || matchedBlock?.language || '';
            const canPreview = Boolean(
              messageId &&
                onPreviewCode &&
                isPreviewableBlock(effectiveLang, rawCode)
            );

            return (
              <CodeBlock
                language={effectiveLang}
                codeText={rawCode}
                canPreview={canPreview}
                onPreview={
                  canPreview && messageId && onPreviewCode
                    ? () =>
                        onPreviewCode({
                          messageId,
                          blockIndex,
                          language: effectiveLang,
                          code: rawCode,
                          isClosed,
                        })
                    : undefined
                }
              >
                {children}
              </CodeBlock>
            );
          },
          code({ className, children, ...props }) {
            const isBlock = Boolean(className && /language-|hljs/.test(className));
            if (!isBlock) {
              return (
                <code className="inline-code" {...props}>
                  {children}
                </code>
              );
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
