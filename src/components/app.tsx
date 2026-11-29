'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { parseSet } from '@/data/parse';
import { readFacts, type Run } from '@/data/run';
import { runRules, type Finding, type Kind } from '@/engine/rules';
import { Checks, Replay, type HoldoutScore } from './reading';
import { KIND_LABEL, markLabel, monthLabel, pesos, sumPesos } from './labels';
import { MARKS, MarkStore, textHash, useMarks, type Mark } from './marks';
import { SourcePane } from './source-pane';

type Tab = 'findings' | 'replay' | 'checks';
type MarkFilter = Mark | 'none' | 'in_total' | '';
const CLOSED: Mark[] = ['settled', 'not_billable'];

const onHash = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};
const readHash = () => {
  if (!window.location.hash.startsWith('#f=')) return '';
  try {
    return decodeURIComponent(window.location.hash.slice(3));
  } catch {
    return '';
  }
};
const openFinding = (id: string) => { window.location.hash = id ? `f=${encodeURIComponent(id)}` : ''; };

export function App({ files, run, holdout }: { files: Record<string, string>; run: Run; holdout: HoldoutScore | null }) {
  const { data, accepted, rejected, findings, unchecked, hash } = useMemo(() => {
    const parsed = parseSet(files);
    if (!parsed.ok) throw new Error('The demo data does not match its format.');
    const facts = readFacts(run, parsed.data);
    return { data: parsed.data, ...facts, ...runRules(parsed.data, facts.accepted), hash: textHash(JSON.stringify([files, run])) };
  }, [files, run]);
  const [store] = useState(() => new MarkStore(hash));
  const state = useMarks(store);
  const openId = useSyncExternalStore(onHash, readHash, () => '');
  const [tab, setTab] = useState<Tab>('findings');
  const [client, setClient] = useState('');
  const [kind, setKind] = useState<Kind | ''>('');
  const [direction, setDirection] = useState<'under' | 'over' | ''>('');
  const [mark, setMark] = useState<MarkFilter>('');
  const [confirming, setConfirming] = useState(false);

  const counted = (d: 'under' | 'over') => findings.filter((f) => f.direction === d && !CLOSED.includes(state.marks[f.id]!));
  const shown = findings
    .filter((f) => (!client || f.clientId === client) && (!kind || f.kind === kind) && (!direction || f.direction === direction)
      && (!mark || (mark === 'in_total' ? !CLOSED.includes(state.marks[f.id]!)
        : mark === 'none' ? !state.marks[f.id] : state.marks[f.id] === mark)))
    .sort((a, b) => b.amount - a.amount);
  const current = findings.find((f) => f.id === openId);
  const name = (id: string) => data.clients.find((c) => c.clientId === id)?.name ?? id;
  const behind = (d: 'under' | 'over') => {
    setTab('findings');
    setDirection(d);
    setClient(''); setKind(''); setMark('in_total');
    openFinding('');
  };
  const subtotal = (m: Mark | 'none', d: 'under' | 'over') =>
    findings.filter((f) => f.direction === d && (m === 'none' ? !state.marks[f.id] : state.marks[f.id] === m));

  return (
    <div className="page">
      <header>
        <p className="kicker">Case file · {data.set.agency} · July to September 2026</p>
        <h1>Revenue Leak Detective</h1>
        <p className="demo">Invented demo data. The company, people and amounts are not real.</p>
      </header>

      <div className="totals">
        <button type="button" className="total-main" data-testid="total-under" onClick={() => behind('under')}>
          <span>Possibly unbilled</span>
          <strong>{pesos(sumPesos(counted('under')))}</strong>
          <small>{counted('under').length} findings. Open them</small>
        </button>
        <button type="button" className="total-side" data-testid="total-over" onClick={() => behind('over')}>
          <span>Possibly overbilled</span>
          <strong>{pesos(sumPesos(counted('over')))}</strong>
          <small>{counted('over').length} findings. Never subtracted from the other total</small>
        </button>
        <table className="subtotals">
          <caption>By mark</caption>
          <thead><tr><th>Mark</th><th className="num">Unbilled</th><th className="num">Overbilled</th></tr></thead>
          <tbody>
            {([...MARKS, 'none'] as const).map((m) => (
              <tr key={m}>
                <td>{m === 'none' ? 'Not reviewed' : m === 'bill' ? 'Bill it / Correct it' : markLabel(m, 'under')}</td>
                <td className="num" data-testid={`subtotal-${m}-under`}>{pesos(sumPesos(subtotal(m, 'under')))}</td>
                <td className="num" data-testid={`subtotal-${m}-over`}>{pesos(sumPesos(subtotal(m, 'over')))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!state.saved && <p role="status" className="warning">Your browser blocks storage, so marks will not be saved.</p>}

      <nav aria-label="Views">
        {([['findings', 'Findings'], ['replay', 'How it was read'], ['checks', 'Checks']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{label}</button>
        ))}
        <span className="spacer" />
        <button type="button" disabled={state.history.length === 0} onClick={() => store.undo()}>Undo</button>
        {confirming ? (
          <span className="confirm">
            Clear all marks?
            <button type="button" onClick={() => { store.reset(); setConfirming(false); }}>Yes, clear</button>
            <button type="button" onClick={() => setConfirming(false)}>Keep them</button>
          </span>
        ) : <button type="button" onClick={() => setConfirming(true)}>Reset marks</button>}
      </nav>

      {tab === 'findings' && (
        <main className={current ? 'board open' : 'board'}>
          <section aria-label="Findings" className="list">
            <form className="filters" onSubmit={(e) => e.preventDefault()}>
              <label>Client<select aria-label="Client" value={client} onChange={(e) => setClient(e.target.value)}>
                <option value="">All</option>
                {data.clients.map((c) => <option key={c.clientId} value={c.clientId}>{c.name}</option>)}
              </select></label>
              <label>Kind<select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as Kind | '')}>
                <option value="">All</option>
                {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select></label>
              <label>Direction<select aria-label="Direction" value={direction} onChange={(e) => setDirection(e.target.value as 'under' | 'over' | '')}>
                <option value="">Both</option><option value="under">Unbilled</option><option value="over">Overbilled</option>
              </select></label>
              <label>Mark<select aria-label="Mark" value={mark} onChange={(e) => setMark(e.target.value as MarkFilter)}>
                <option value="">Any</option><option value="in_total">In the total</option><option value="none">Not reviewed</option>
                {MARKS.map((m) => <option key={m} value={m}>{m === 'bill' ? 'Bill it / Correct it' : markLabel(m, 'under')}</option>)}
              </select></label>
            </form>
            <ul>
              {shown.map((f) => (
                <li key={f.id}>
                  <button type="button" data-testid="finding" data-id={f.id} aria-pressed={f.id === openId} onClick={() => openFinding(f.id)}>
                    <span className="what">{KIND_LABEL[f.kind]}{f.direction === 'over' ? ' (over)' : ''}</span>
                    <span className="num">{pesos(f.amount)}</span>
                    <span className="who">{name(f.clientId)} · {monthLabel(f.month)}</span>
                    <span className="who">{state.marks[f.id] ? markLabel(state.marks[f.id]!, f.direction) : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
            {shown.length === 0 && <p className="note">No findings match these filters.</p>}
          </section>
          {current
            ? <FindingView key={current.id} finding={current} clientName={name(current.clientId)} mark={state.marks[current.id]}
                onMark={(m) => store.set(current.id, m)}
                pane={(label, sources) => <SourcePane label={label} sources={sources} data={data} checked={accepted} />} />
            : <p className="note empty">Choose a finding to see how the amount was worked out and where each number comes from.</p>}
        </main>
      )}
      {tab === 'replay' && <main><Replay run={run} data={data} accepted={accepted} clientName={name} /></main>}
      {tab === 'checks' && <main><Checks rejected={rejected} unchecked={unchecked} clientName={name} holdout={holdout} /></main>}
      <footer>An amount here is possibly unbilled, not money owed. A person decides. Marks stay in this browser.</footer>
    </div>
  );
}

function FindingView({ finding, clientName, mark, onMark, pane }: {
  finding: Finding; clientName: string; mark: Mark | undefined; onMark: (m: Mark | null) => void;
  pane: (label: string, sources: Finding['steps'][number]['sources']) => React.ReactNode;
}) {
  const [step, setStep] = useState(0);
  const active = finding.steps[step]!;
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    // On narrow screens the finding sits below the whole list.
    if (window.matchMedia('(max-width: 47.99rem)').matches) section.current?.scrollIntoView();
  }, []);
  return (
    <>
      <section className="finding" aria-label="Finding" ref={section}>
        <p className="kicker">{clientName} · {monthLabel(finding.month)}</p>
        <h2>{KIND_LABEL[finding.kind]}</h2>
        <p className="amount">{pesos(finding.amount)} <small>possibly {finding.direction === 'under' ? 'unbilled' : 'overbilled'}</small></p>
        <p className="note">Each line opens the place its number comes from.</p>
        <ol className="steps">
          {finding.steps.map((s, i) => (
            <li key={s.label}>
              <button type="button" data-testid="step" aria-pressed={i === step} onClick={() => setStep(i)}
                data-rows={s.sources.filter((x) => x.type !== 'fact').map((x) => x.id).sort().join(' ')}
                data-facts={s.sources.filter((x) => x.type === 'fact').length}>
                <span>{s.label}</span><span className="num">{s.value}</span>
              </button>
            </li>
          ))}
        </ol>
        <fieldset className="marks">
          <legend>Your decision</legend>
          {MARKS.map((m) => (
            <button key={m} type="button" data-testid={`mark-${m}`} aria-pressed={mark === m} onClick={() => onMark(mark === m ? null : m)}>
              {markLabel(m, finding.direction)}
            </button>
          ))}
        </fieldset>
      </section>
      {pane(active.label, active.sources)}
    </>
  );
}
