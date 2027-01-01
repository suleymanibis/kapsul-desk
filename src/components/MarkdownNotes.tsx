import { Fragment, type ReactNode } from 'react';

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'hr' }
  | { type: 'code'; code: string }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'paragraph'; text: string };

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'strike'; value: string }
  | { type: 'link'; label: string; url: string };

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function parseInlineMarkdown(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  // Matches: `code` | [label](url with optional balanced parens, linear-time) | **bold** | ~~strike~~ | *italic*
  const pattern =
    /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\))|(\*\*([^*\n]+?)\*\*)|(~~([^~\n]+?)~~)|(\*([^*\n]+?)\*)/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ type: 'text', value: text.slice(lastIdx, match.index) });
    }

    if (match[1]) {
      tokens.push({ type: 'code', value: match[1].slice(1, -1) });
    } else if (match[2]) {
      const label = match[3];
      const url = match[4];
      if (!url) {
        tokens.push({ type: 'text', value: match[2] });
      } else if (isSafeHttpUrl(url)) {
        tokens.push({ type: 'link', label, url });
      } else {
        tokens.push({ type: 'text', value: label });
      }
    } else if (match[5]) {
      tokens.push({ type: 'bold', value: match[6] });
    } else if (match[7]) {
      tokens.push({ type: 'strike', value: match[8] });
    } else if (match[9]) {
      tokens.push({ type: 'italic', value: match[10] });
    }

    lastIdx = pattern.lastIndex;
  }

  if (lastIdx < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIdx) });
  }

  return tokens;
}

export function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const normalized = (source || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing ```
      blocks.push({ type: 'code', code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule (---, ***, ___)
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // ATX Headings (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3 | 4,
        text: headingMatch[2],
      });
      i++;
      continue;
    }

    // Blockquote (> ...)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered list (- , * , • )
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (/^[-*•]\s+/.test(cur)) {
          items.push(cur.replace(/^[-*•]\s+/, ''));
          i++;
        } else if (cur && /^\s{2,}/.test(lines[i]) && items.length > 0) {
          // Wrapped continuation line of previous bullet
          items[items.length - 1] += ` ${cur}`;
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list (1. , 2. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (/^\d+\.\s+/.test(cur)) {
          items.push(cur.replace(/^\d+\.\s+/, ''));
          i++;
        } else if (cur && /^\s{2,}/.test(lines[i]) && items.length > 0) {
          items[items.length - 1] += ` ${cur}`;
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith('```') ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        /^#{1,4}\s+/.test(cur) ||
        /^>\s?/.test(cur) ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    }
  }

  return blocks;
}

function renderInline(text: string, onOpenLink?: (url: string) => void): ReactNode[] {
  return parseInlineMarkdown(text).map((tok, idx) => {
    switch (tok.type) {
      case 'code':
        return (
          <code className="md-code" key={idx}>
            {tok.value}
          </code>
        );
      case 'bold':
        return <strong key={idx}>{renderInline(tok.value, onOpenLink)}</strong>;
      case 'italic':
        return <em key={idx}>{renderInline(tok.value, onOpenLink)}</em>;
      case 'strike':
        return <del key={idx}>{renderInline(tok.value, onOpenLink)}</del>;
      case 'link':
        return (
          <a
            key={idx}
            href={tok.url}
            className="md-link"
            onClick={(e) => {
              e.preventDefault();
              if (onOpenLink) onOpenLink(tok.url);
              else void window.kapsul?.system?.openExternal(tok.url);
            }}
          >
            {tok.label}
          </a>
        );
      default:
        return <Fragment key={idx}>{tok.value}</Fragment>;
    }
  });
}

interface MarkdownNotesProps {
  markdown: string;
  onOpenLink?: (url: string) => void;
}

export function MarkdownNotes({ markdown, onOpenLink }: MarkdownNotesProps) {
  const blocks = parseMarkdownBlocks(markdown);

  if (blocks.length === 0) return null;

  return (
    <div className="md-notes">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const cls = `md-h md-h${block.level}`;
            return (
              <div className={cls} key={idx}>
                {renderInline(block.text, onOpenLink)}
              </div>
            );
          }
          case 'hr':
            return <hr className="md-hr" key={idx} />;
          case 'code':
            return (
              <pre className="md-pre" key={idx}>
                <code>{block.code}</code>
              </pre>
            );
          case 'blockquote':
            return (
              <blockquote className="md-quote" key={idx}>
                {block.lines.map((line, li) => (
                  <div key={li}>{renderInline(line, onOpenLink)}</div>
                ))}
              </blockquote>
            );
          case 'ul':
            return (
              <ul className="md-list md-ul" key={idx}>
                {block.items.map((item, ii) => (
                  <li key={ii}>{renderInline(item, onOpenLink)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol className="md-list md-ol" key={idx}>
                {block.items.map((item, ii) => (
                  <li key={ii}>{renderInline(item, onOpenLink)}</li>
                ))}
              </ol>
            );
          case 'paragraph':
            return (
              <p className="md-p" key={idx}>
                {renderInline(block.text, onOpenLink)}
              </p>
            );
        }
      })}
    </div>
  );
}
