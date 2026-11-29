'use client';

import { useEffect, useRef } from 'react';
import type { Dataset } from '@/data/schemas';
import type { Checked } from '@/engine/quote-check';
import { isChat } from '@/engine/quote-check';
import type { Source } from '@/engine/rules';
import { pesos } from './labels';

const JUDGMENT: Record<string, string> = {
  increase: 'Read by AI: that a price changes, and whether a condition applies.',
  extra: 'Read by AI: what was decided about this job.',
  waiver: 'Read by AI: what was waived.',
  retainer: 'Read by AI: whether unused hours carry over.',
};

function Document({ file, text, marks, scroll }: { file: string; text: string; marks: { start: number; end: number }[]; scroll: boolean }) {
  const first = useRef<HTMLElement>(null);
  const box = useRef<HTMLPreElement>(null);
  const places = marks.map((m) => m.start).join();
  useEffect(() => {
    // Scroll the document only, so the page does not jump.
    const mark = first.current;
    const pre = box.current;
    if (scroll && mark && pre) {
      pre.scrollTop += mark.getBoundingClientRect().top - pre.getBoundingClientRect().top - pre.clientHeight / 3;
    }
  }, [scroll, places]);
  const parts: React.ReactNode[] = [];
  let at = 0;
  [...marks].sort((a, b) => a.start - b.start).forEach((m, i) => {
    if (m.start < at) return;
    parts.push(text.slice(at, m.start));
    parts.push(<mark key={m.start} ref={i === 0 ? first : undefined}>{text.slice(m.start, m.end)}</mark>);
    at = m.end;
  });
  parts.push(text.slice(at));
  return (
    <figure className="doc" data-testid="document">
      <figcaption>{isChat(file) ? 'Chat' : 'Contract'} · {file}</figcaption>
      <pre ref={box} tabIndex={0} aria-label={`Text of ${file}`}>{parts}</pre>
    </figure>
  );
}

export function SourcePane({ label, sources, data, checked }: { label: string; sources: Source[]; data: Dataset; checked: Checked[] }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), [label, sources]);
  const ids = (type: Source['type']) => new Set(sources.filter((s) => s.type === type).map((s) => s.id));
  const invoices = data.invoices.filter((l) => ids('invoice').has(l.lineId));
  const time = data.time.filter((r) => ids('time').has(r.entryId));
  const facts = checked.filter((c) => ids('fact').has(c.fact.id));
  const files = new Map<string, { start: number; end: number }[]>();
  facts.forEach((c) => c.located.forEach((l) => files.set(l.file, [...(files.get(l.file) ?? []), { start: l.start, end: l.end }])));
  const judgments = [...new Set(facts.map((c) => JUDGMENT[c.fact.type]).filter(Boolean))];
  return (
    <section className="pane" aria-label="Source" data-testid="source">
      <h3 ref={heading} tabIndex={-1}>Source: {label}</h3>
      {invoices.length > 0 && (
        <div className="scroll-x" role="region" aria-label="Invoice lines, scrollable" tabIndex={0}>
          <table>
            <caption>Invoice lines</caption>
            <thead><tr><th>Invoice</th><th>Date</th><th>For</th><th>Item</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {invoices.map((l) => (
                <tr key={l.lineId} data-row={l.lineId}>
                  <td>{l.invoiceNo}</td><td>{l.invoiceDate}</td><td>{l.serviceMonth}</td><td>{l.jobCode || l.chargeCode}</td>
                  <td className="num">{l.quantityMinutes / 60}</td><td className="num">{pesos(l.unitPrice)}</td><td className="num">{pesos(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {time.length > 0 && (
        <div className="scroll-x" role="region" aria-label="Timesheet rows, scrollable" tabIndex={0}>
          <table>
            <caption>Timesheet rows</caption>
            <thead><tr><th>Date</th><th>Person</th><th>Code</th><th>Note</th><th className="num">Hours</th></tr></thead>
            <tbody>
              {time.map((r) => (
                <tr key={r.entryId} data-row={r.entryId}>
                  <td>{r.date}</td><td>{r.person}</td><td>{r.chargeCode || r.jobCode}</td><td>{r.description}</td>
                  <td className="num">{r.minutes / 60}</td>
                </tr>
              ))}
              <tr className="total"><td colSpan={4}>Total</td><td className="num">{time.reduce((a, r) => a + r.minutes, 0) / 60}</td></tr>
            </tbody>
          </table>
        </div>
      )}
      {judgments.map((j) => <p key={j} className="note">{j} The highlighted words are copied from the document and were found there by code.</p>)}
      {[...files].map(([file, marks], i) => (
        <Document key={file} file={file} text={data.docs[file] ?? ''} marks={marks} scroll={i === 0} />
      ))}
    </section>
  );
}
