'use client';

import { useState } from 'react';
import type { Dataset, Fact } from '@/data/schemas';
import type { RejectedFact, Run } from '@/data/run';
import type { Checked } from '@/engine/quote-check';
import type { Unchecked } from '@/engine/rules';
import { pesos } from './labels';

export type HoldoutScore = {
  leaks: number; found: number; missed: number; falseAlarms: number; unchecked: number; amountError: number;
  missedCentavos: number; pass: boolean; factsAccepted: number; factsRejected: number;
};

export function factSummary(f: Fact): string {
  const money = (n: number) => pesos(Math.round(n * 100));
  switch (f.type) {
    case 'rate': return `${f.chargeCode} costs ${money(f.amount)} from ${f.effectiveFrom}`;
    case 'retainer': return `Retainer ${money(f.monthlyFee)} a month, ${f.includedHours} hours included, then ${money(f.overageRate)} an hour; unused hours ${f.rollover === 'none' ? 'lapse' : 'carry one month'}`;
    case 'increase': return `${f.chargeCode} changes ${f.newAmount != null ? `to ${money(f.newAmount)}` : `by ${f.percent}%`} on ${f.effectiveFrom}${f.conditional ? ', if a condition is met' : ''}`;
    case 'notice': return `Notice sent for the ${f.chargeCode} change on ${f.effectiveFrom}`;
    case 'cap': return `${f.chargeCode} is capped at ${f.maxHours} hours a month`;
    case 'extra': return `${f.jobCode} ${f.status}${f.amount != null ? ` at ${money(f.amount)}` : ''}, ${f.date}`;
    case 'waiver': return `${f.chargeCode ?? f.jobCode} ${f.target === 'increase' ? 'increase skipped' : 'not charged'}, ${f.fromMonth} to ${f.toMonth}`;
  }
}

export function Replay({ run, data, accepted, clientName }: { run: Run; data: Dataset; accepted: Checked[]; clientName: (id: string) => string }) {
  const [at, setAt] = useState(0);
  const total = data.clients.length;
  const { clientId } = data.clients[at]!;
  const facts = accepted.filter((c) => c.fact.clientId === clientId);
  return (
    <section className="reading">
      <h2>Replay of a saved run</h2>
      <p>
        The AI does not run on this page. It read the contracts and chats on {run.date.slice(0, 10)} using {run.model}, one client at a time, and
        its output was saved. Code then confirmed every quote and did all the arithmetic here in your browser.
      </p>
      <p className="step-count">Client {at + 1} of {total}: <strong>{clientName(clientId)}</strong></p>
      <div className="pager">
        <button type="button" disabled={at === 0} onClick={() => setAt(at - 1)}>Previous</button>
        <button type="button" disabled={at === total - 1} onClick={() => setAt(at + 1)}>Next</button>
      </div>
      <ol className="facts">
        {facts.map((c) => (
          <li key={c.fact.id}>
            <p>{factSummary(c.fact)}</p>
            {c.located.map((l) => <blockquote key={`${l.file}${l.start}`}>{l.quote}<cite>{l.file}, line {l.line}</cite></blockquote>)}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Checks({ rejected, unchecked, clientName, holdout }: {
  rejected: RejectedFact[]; unchecked: Unchecked[]; clientName: (id: string) => string; holdout: HoldoutScore | null;
}) {
  return (
    <section className="reading">
      <h2>Checks</h2>
      <h3>Facts the code refused</h3>
      {rejected.length === 0 ? <p>None. Every quote was found, word for word, in its document.</p> : (
        <ul>{rejected.map((r) => <li key={r.id}>{clientName(r.clientId)}, {r.type}: {r.reason}. <q>{r.quote}</q></li>)}</ul>
      )}
      <h3>Could not check</h3>
      {unchecked.length === 0 ? <p>None. These would never be counted as zero.</p> : (
        <ul>{unchecked.map((u) => <li key={u.id}>{clientName(u.clientId)}, {u.subject}: {u.reason}</li>)}</ul>
      )}
      <h3>Score on a hidden set</h3>
      {holdout ? (
        <p data-testid="holdout">
          Found {holdout.found} of {holdout.leaks} planted leaks, {holdout.missed} missed, {holdout.falseAlarms} false {holdout.falseAlarms === 1 ? 'alarm' : 'alarms'}. Amount error on found
          leaks {(holdout.amountError * 100).toFixed(2)}%, missed amount {pesos(holdout.missedCentavos)}. {holdout.pass ? 'It met its pass marks.' : 'It did not meet its pass marks.'} The
          set was written by an AI model, so real documents may score lower.
        </p>
      ) : <p>Not run yet.</p>}
    </section>
  );
}
