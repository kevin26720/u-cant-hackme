import type { ReactNode } from 'react';

/**
 * Minimal, safe Markdown for the challenge writeups (SOLUTION.md, Phase 8G). It only builds React
 * elements from text — never dangerouslySetInnerHTML — so HTML inside a writeup is shown as text,
 * and links are not rendered as anchors (a writeup cannot point the player anywhere).
 *
 * Supported (what the writeups use): headings (#..######), paragraphs, "-"/"*" and "1." lists,
 * "> " quotes, fenced code blocks (```), `inline code`, **bold** and *italic*.
 */

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'code'; text: string };

const FENCE = /^\s*```/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (FENCE.test(line)) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE.test(lines[i])) body.push(lines[i++]);
      i += 1; // closing fence (or end of text)
      blocks.push({ kind: 'code', text: body.join('\n') });
      continue;
    }
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      blocks.push({ kind: 'heading', level: h[1].length, text: h[2].trim() });
      i += 1;
      continue;
    }
    for (const [re, kind] of [[BULLET, 'ul'], [ORDERED, 'ol']] as const) {
      if (re.test(line)) {
        const items: string[] = [];
        while (i < lines.length && re.test(lines[i])) {
          let item = re.exec(lines[i])![1];
          i += 1;
          // indented continuation lines belong to the item
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !BULLET.test(lines[i]) && !ORDERED.test(lines[i]) && !FENCE.test(lines[i])) {
            item += ' ' + lines[i++].trim();
          }
          items.push(item);
        }
        blocks.push({ kind, items });
        break;
      }
    }
    if (BULLET.test(line) || ORDERED.test(line)) continue;
    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) body.push(QUOTE.exec(lines[i++])![1]);
      blocks.push({ kind: 'quote', text: body.join(' ').trim() });
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length && lines[i].trim() !== '' && !FENCE.test(lines[i]) && !HEADING.test(lines[i]) &&
      !BULLET.test(lines[i]) && !ORDERED.test(lines[i]) && !QUOTE.test(lines[i])
    ) {
      para.push(lines[i++].trim());
    }
    blocks.push({ kind: 'para', text: para.join(' ') });
  }
  return blocks;
}

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;

/** `code`, **bold** and *italic*; everything else is plain text (React escapes it). */
export function renderInline(text: string): ReactNode[] {
  return text.split(INLINE).filter((part) => part !== '').map((part, i) => {
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="break-all rounded-sm px-1 font-mono text-[0.92em]" style={{ background: 'rgba(255,255,255,0.08)' }}>
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-semibold" style={{ color: 'var(--st-text-primary)' }}>{part.slice(2, -2)}</strong>;
    }
    if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

const HEADING_CLASS = ['text-base', 'text-sm', 'text-sm', 'text-xs', 'text-xs', 'text-xs'];

export function MarkdownView({ source, accent }: { source: string; accent?: string }) {
  return (
    <div data-testid="markdown-view" className="flex min-w-0 flex-col gap-2 break-words text-xs leading-relaxed" style={{ color: 'var(--st-text-secondary)' }}>
      {parseMarkdown(source).map((b, i) => {
        switch (b.kind) {
          case 'heading':
            return (
              <p key={i} role="heading" aria-level={b.level} className={`mt-1 font-semibold ${HEADING_CLASS[b.level - 1]}`} style={{ color: accent ?? 'var(--st-text-primary)' }}>
                {renderInline(b.text)}
              </p>
            );
          case 'ul':
            return (
              <ul key={i} className="list-disc space-y-1 pl-5">
                {b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}
              </ul>
            );
          case 'ol':
            return (
              <ol key={i} className="list-decimal space-y-1 pl-5">
                {b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}
              </ol>
            );
          case 'quote':
            return (
              <blockquote key={i} className="border-l-2 pl-3 italic" style={{ borderColor: 'var(--st-border)' }}>
                {renderInline(b.text)}
              </blockquote>
            );
          case 'code':
            return (
              <pre key={i} className="max-w-full overflow-x-auto p-2 font-mono text-[11px]" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)', color: 'var(--st-text-primary)' }}>
                <code>{b.text}</code>
              </pre>
            );
          default:
            return <p key={i}>{renderInline(b.text)}</p>;
        }
      })}
    </div>
  );
}
