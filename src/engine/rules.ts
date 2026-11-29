import type { Dataset, Fact, FactOf, InvoiceRow, TimeRow } from '@/data/schemas';
import { applyPercent, formatPesos, priceForMinutes, toCentavos, type Centavos } from './money.ts';
import type { Checked } from './quote-check.ts';

export type Kind = 'unbilled_hours' | 'over_retainer' | 'wrong_rate' | 'missed_increase' | 'unbilled_extra' | 'duplicate_bill';
export type Source = { type: 'invoice' | 'time' | 'fact'; id: string };
export type Step = { label: string; value: string; sources: Source[] };
export type Finding = {
  id: string;
  kind: Kind;
  direction: 'under' | 'over';
  clientId: string;
  month: string;
  key: string;
  amount: Centavos;
  steps: Step[];
};
export type Unchecked = { id: string; clientId: string; subject: string; reason: string };
export type Result = { findings: Finding[]; unchecked: Unchecked[] };

type Price = { amount: Centavos; sources: Source[]; superseded: Centavos[]; chain: Step[] };
type Time = { minutes: number; sources: Source[]; note: string; working: Step[] };
type Outcome<T> = { ok: true; value: T } | { ok: false; problem: string };

const NO_RETAINER = 'no retainer terms found';
const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const bad = (problem: string): { ok: false; problem: string } => ({ ok: false, problem });
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const hoursText = (minutes: number) => `${minutes / 60} h`;
const factSource = (fact: Fact): Source => ({ type: 'fact', id: fact.id });
const lineSource = (line: InvoiceRow): Source => ({ type: 'invoice', id: line.lineId });
const timeSources = (rows: TimeRow[]): Source[] => rows.map((r) => ({ type: 'time', id: r.entryId }));
// The earlier prices are shown only when an increase changed the starting one.
const priceSteps = (label: string, price: Price): Step[] => [
  ...(price.chain.length > 1 ? price.chain : []),
  { label, value: formatPesos(price.amount), sources: price.sources },
];
const latestFirst = <T extends { effectiveFrom: string }>(facts: T[], month: string) =>
  facts.filter((f) => f.effectiveFrom.slice(0, 7) <= month)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));

export function previousMonth(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`;
}

export function removeCredited(lines: InvoiceRow[]): InvoiceRow[] {
  const reversed = new Set(lines.filter((l) => l.kind === 'credit').map((l) => l.creditsLineId));
  return lines.filter((l) => l.kind !== 'credit' && !reversed.has(l.lineId));
}

class Terms {
  private readonly data: Dataset;
  private readonly checked: Checked[];
  private readonly firstMonth: string;

  constructor(data: Dataset, checked: Checked[]) {
    this.data = data;
    this.checked = checked;
    this.firstMonth = data.set.quarterStart.slice(0, 7);
  }

  facts<T extends Fact['type']>(clientId: string, type: T): FactOf<T>[] {
    return this.checked.map((c) => c.fact)
      .filter((f): f is FactOf<T> => f.type === type && f.clientId === clientId);
  }

  waived(clientId: string, target: 'increase' | 'charge', code: string, month: string): boolean {
    return this.facts(clientId, 'waiver').some((w) => w.target === target && w.chargeCode === code
      && w.fromMonth <= month && month <= w.toMonth);
  }

  price(clientId: string, code: string, month: string): Outcome<Price> {
    const bases = [
      ...this.facts(clientId, 'rate').filter((f) => f.chargeCode === code)
        .map((f) => ({ fact: f as Fact, effectiveFrom: f.effectiveFrom, amount: toCentavos(f.amount) })),
      ...this.facts(clientId, 'retainer').filter(() => code === 'RET' || code === 'OVER')
        .map((f) => ({
          fact: f as Fact,
          effectiveFrom: f.effectiveFrom,
          amount: toCentavos(code === 'RET' ? f.monthlyFee : f.overageRate),
        })),
    ];
    const usable = latestFirst(bases, month);
    const base = usable[0];
    if (!base) return bad(`no price found for ${code}`);
    const same = usable.filter((b) => b.effectiveFrom === base.effectiveFrom);
    if (same.some((b) => b.amount !== base.amount)) return bad(`conflicting prices for ${code}`);

    const started = same.map((b) => factSource(b.fact));
    const price: Price = {
      amount: base.amount,
      sources: [...started],
      superseded: [],
      chain: [{ label: `Price from ${base.effectiveFrom}`, value: formatPesos(base.amount), sources: started }],
    };
    const increases = latestFirst(
      this.facts(clientId, 'increase').filter((f) => f.chargeCode === code && f.effectiveFrom > base.effectiveFrom),
      month,
    ).reverse();
    for (const date of new Set(increases.map((f) => f.effectiveFrom))) {
      const group = increases.filter((f) => f.effectiveFrom === date);
      const first = group[0]!;
      const terms = (f: FactOf<'increase'>) => `${f.newAmount ?? ''}|${f.percent ?? ''}|${f.conditional}`;
      if (group.some((f) => terms(f) !== terms(first))) return bad(`conflicting increases for ${code}`);
      const notice = this.facts(clientId, 'notice').find((n) => n.chargeCode === code && n.effectiveFrom === date);
      if (first.conditional && !notice) continue;
      if (this.waived(clientId, 'increase', code, month)) continue;
      price.superseded.push(price.amount);
      price.amount = first.newAmount != null ? toCentavos(first.newAmount) : applyPercent(price.amount, first.percent!);
      const changed = [...group.map(factSource), ...(first.conditional && notice ? [factSource(notice)] : [])];
      price.sources.push(...changed);
      price.chain.push({
        label: first.newAmount != null ? `Changed from ${date}` : `Raised ${first.percent}% from ${date}`,
        value: formatPesos(price.amount),
        sources: changed,
      });
    }
    return ok(price);
  }

  logged(clientId: string, code: string, month: string): TimeRow[] {
    return this.data.time.filter((r) => r.clientId === clientId && r.chargeCode === code
      && r.date.startsWith(month) && r.billable === 'yes');
  }

  private retainer(clientId: string, month: string): Outcome<FactOf<'retainer'>> {
    const usable = latestFirst(this.facts(clientId, 'retainer'), month);
    const first = usable[0];
    if (!first) return bad(NO_RETAINER);
    const clash = usable.some((f) => f.effectiveFrom === first.effectiveFrom
      && (f.includedHours !== first.includedHours || f.rollover !== first.rollover));
    return clash ? bad('conflicting retainer terms') : ok(first);
  }

  chargeable(clientId: string, code: string, month: string): Outcome<Time> {
    const rows = this.logged(clientId, code, month);
    const total = sum(rows.map((r) => r.minutes));
    if (code === 'RET') return this.beyondRetainer(clientId, month, rows, total);
    const caps = this.facts(clientId, 'cap').filter((c) => c.chargeCode === code);
    const cap = caps[0];
    if (!cap) return ok({ minutes: total, sources: timeSources(rows), note: '', working: [] });
    if (caps.some((c) => c.maxHours !== cap.maxHours)) return bad(`conflicting caps for ${code}`);
    const limit = Math.round(cap.maxHours * 60);
    return ok({
      minutes: Math.min(total, limit),
      sources: [...timeSources(rows), factSource(cap)],
      note: `capped at ${hoursText(limit)}`,
      working: [
        { label: 'Billable time logged', value: hoursText(total), sources: timeSources(rows) },
        { label: 'Most that may be billed in a month', value: hoursText(limit), sources: [factSource(cap)] },
      ],
    });
  }

  private beyondRetainer(clientId: string, month: string, rows: TimeRow[], total: number): Outcome<Time> {
    const terms = this.retainer(clientId, month);
    if (!terms.ok) return terms;
    const sources = [...timeSources(rows), factSource(terms.value)];
    let available = Math.round(terms.value.includedHours * 60);
    let note = `${hoursText(total)} logged, ${hoursText(available)} included`;
    const working: Step[] = [
      { label: 'Time logged on the retainer', value: hoursText(total), sources: timeSources(rows) },
      { label: 'Included each month', value: hoursText(available), sources: [factSource(terms.value)] },
    ];
    if (terms.value.rollover === 'next_month' && month > this.firstMonth) {
      const before = previousMonth(month);
      const prior = this.retainer(clientId, before);
      if (!prior.ok && prior.problem !== NO_RETAINER) return prior;
      if (prior.ok) {
        const priorRows = this.logged(clientId, 'RET', before);
        const unused = Math.max(0, Math.round(prior.value.includedHours * 60) - sum(priorRows.map((r) => r.minutes)));
        available += unused;
        note += `, ${hoursText(unused)} carried over`;
        working.push({
          label: `Unused hours carried from ${before}`,
          value: hoursText(unused),
          sources: [...timeSources(priorRows), factSource(prior.value)],
        });
      }
    }
    return ok({ minutes: Math.max(0, total - available), sources, note, working });
  }
}

type Out = { add: (f: Omit<Finding, 'id'>) => void; note: (clientId: string, subject: string, reason: string) => void };

function findDuplicates(active: InvoiceRow[], terms: Terms, out: Out): Set<string> {
  const duplicates = new Set<string>();
  const groups = Map.groupBy(active, (l) =>
    [l.clientId, l.kind, l.chargeCode, l.jobCode, l.serviceMonth, l.quantityMinutes, l.unitPrice].join('|'));
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const ordered = [...group].sort((a, b) =>
      a.invoiceDate.localeCompare(b.invoiceDate) || a.lineId.localeCompare(b.lineId));
    const first = ordered[0]!;
    const timed = first.kind === 'hours' || first.kind === 'overage';
    const time = timed
      ? terms.chargeable(first.clientId, first.kind === 'overage' ? 'RET' : first.chargeCode, first.serviceMonth)
      : undefined;
    if (time && !time.ok) {
      out.note(first.clientId, `${first.serviceMonth} repeated lines`, time.problem);
      continue;
    }
    for (const line of ordered.slice(1)) {
      if (time) {
        const billed = sum(active
          .filter((l) => l.clientId === line.clientId && l.kind === line.kind && l.chargeCode === line.chargeCode
            && l.serviceMonth === line.serviceMonth && !duplicates.has(l.lineId))
          .map((l) => l.quantityMinutes));
        if (billed - time.value.minutes < line.quantityMinutes) break;
      }
      duplicates.add(line.lineId);
      out.add({
        kind: 'duplicate_bill',
        direction: 'over',
        clientId: line.clientId,
        month: line.serviceMonth,
        key: `${line.clientId}|${line.lineId}`,
        amount: line.amount as Centavos,
        steps: [
          { label: `First billed on ${first.invoiceNo}`, value: formatPesos(first.amount as Centavos), sources: [lineSource(first)] },
          { label: `Same charge on ${line.invoiceNo}`, value: formatPesos(line.amount as Centavos), sources: [lineSource(line)] },
          ...(time ? [...time.value.working, { label: 'Chargeable time', value: hoursText(time.value.minutes), sources: time.value.sources }] : []),
        ],
      });
    }
  }
  return duplicates;
}

function checkPrices(lines: InvoiceRow[], terms: Terms, out: Out): void {
  for (const line of lines) {
    if (line.kind === 'extra') continue;
    const code = line.kind === 'retainer' ? 'RET' : line.kind === 'overage' ? 'OVER' : line.chargeCode;
    const price = terms.price(line.clientId, code, line.serviceMonth);
    if (!price.ok) {
      out.note(line.clientId, `line ${line.lineId}`, price.problem);
      continue;
    }
    const billed = line.unitPrice as Centavos;
    const { amount: expected, superseded, sources } = price.value;
    if (billed === expected) continue;
    const difference = Math.abs(expected - billed) as Centavos;
    const whole = line.kind === 'retainer';
    const amount = whole ? difference : priceForMinutes(difference, line.quantityMinutes);
    out.add({
      kind: billed < expected && superseded.includes(billed) ? 'missed_increase' : 'wrong_rate',
      direction: billed < expected ? 'under' : 'over',
      clientId: line.clientId,
      month: line.serviceMonth,
      key: `${line.clientId}|${line.lineId}`,
      amount,
      steps: [
        ...priceSteps(`Price in effect for ${code}`, price.value),
        { label: `Price billed on ${line.invoiceNo}`, value: formatPesos(billed), sources: [lineSource(line)] },
        {
          label: `${formatPesos(Math.max(expected, billed) as Centavos)} less ${formatPesos(Math.min(expected, billed) as Centavos)}`
            + (whole ? '' : `, × ${hoursText(line.quantityMinutes)}`),
          value: formatPesos(amount),
          sources: [lineSource(line), ...sources],
        },
      ],
    });
  }
}

function searchedLines(lines: InvoiceRow[], clientId: string, month?: string): Source[] {
  const own = lines.filter((l) => l.clientId === clientId);
  const inMonth = own.filter((l) => l.serviceMonth === month);
  return (inMonth.length ? inMonth : own).map(lineSource);
}

function checkTime(clientId: string, data: Dataset, lines: InvoiceRow[], terms: Terms, out: Out): void {
  const groups = new Set(data.time.filter((r) => r.clientId === clientId && r.chargeCode && r.billable === 'yes')
    .map((r) => `${r.date.slice(0, 7)} ${r.chargeCode}`));
  for (const group of [...groups].sort()) {
    const [month, code] = group.split(' ') as [string, string];
    if (terms.waived(clientId, 'charge', code, month)) continue;
    const retainer = code === 'RET';
    const time = terms.chargeable(clientId, code, month);
    if (!time.ok) {
      out.note(clientId, group, time.problem);
      continue;
    }
    const billedLines = lines.filter((l) => l.clientId === clientId && l.serviceMonth === month
      && (retainer ? l.kind === 'overage' : l.kind === 'hours' && l.chargeCode === code));
    const billed = sum(billedLines.map((l) => l.quantityMinutes));
    const gap = time.value.minutes - billed;
    if (gap <= 0) continue;
    const price = terms.price(clientId, retainer ? 'OVER' : code, month);
    if (!price.ok) {
      out.note(clientId, group, price.problem);
      continue;
    }
    const amount = priceForMinutes(price.value.amount, gap);
    const detail = time.value.note ? ` (${time.value.note})` : '';
    // With nothing billed, the evidence is the invoices that were searched.
    const searched = searchedLines(lines, clientId, month);
    out.add({
      kind: retainer ? 'over_retainer' : 'unbilled_hours',
      direction: 'under',
      clientId,
      month,
      key: `${clientId}|${month}|${code}`,
      amount,
      steps: [
        ...time.value.working,
        { label: `${retainer ? 'Time beyond the retainer' : 'Time that can be billed'}${detail}`, value: hoursText(time.value.minutes), sources: time.value.sources },
        {
          label: billed ? 'Time billed' : 'Time billed: no invoice line for it (invoices searched)',
          value: hoursText(billed),
          sources: billed ? billedLines.map(lineSource) : searched.length ? searched : time.value.sources,
        },
        ...priceSteps('Hourly price', price.value),
        { label: `${formatPesos(price.value.amount)} × ${hoursText(gap)} not billed`, value: formatPesos(amount), sources: [...time.value.sources, ...price.value.sources] },
      ],
    });
  }
}

function checkExtras(clientId: string, data: Dataset, lines: InvoiceRow[], terms: Terms, checked: Checked[], out: Out): void {
  const place = new Map(checked.map((c) => [c.fact.id, c.located[0]!]));
  for (const [job, history] of Map.groupBy(terms.facts(clientId, 'extra'), (f) => f.jobCode)) {
    const newest = history.map((f) => f.date).sort().at(-1)!;
    const tied = history.filter((f) => f.date === newest)
      .sort((a, b) => place.get(a.id)!.start - place.get(b.id)!.start);
    const latest = tied.at(-1)!;
    const differ = tied.some((f) => f.status !== latest.status || (f.amount ?? null) !== (latest.amount ?? null));
    if (differ && new Set(tied.map((f) => place.get(f.id)!.file)).size > 1) {
      out.note(clientId, job, 'conflicting statements about this job');
      continue;
    }
    const waived = terms.facts(clientId, 'waiver').some((w) => w.target === 'job' && w.jobCode === job);
    if (latest.status !== 'approved' || waived) continue;
    const billedLines = lines.filter((l) => l.kind === 'extra' && l.clientId === clientId && l.jobCode === job
      && l.invoiceDate <= data.set.invoicesThrough);
    const approved = toCentavos(latest.amount!);
    const billed = sum(billedLines.map((l) => l.amount)) as Centavos;
    if (billed >= approved) continue;
    const amount = (approved - billed) as Centavos;
    const searched = searchedLines(lines, clientId);
    out.add({
      kind: 'unbilled_extra',
      direction: 'under',
      clientId,
      month: latest.date.slice(0, 7),
      key: `${clientId}|${job}`,
      amount,
      steps: [
        { label: `Approved price of ${job}`, value: formatPesos(approved), sources: [factSource(latest)] },
        {
          label: billed ? `Billed for ${job}` : `Billed for ${job}: no invoice line names it (invoices searched)`,
          value: formatPesos(billed),
          sources: billed ? billedLines.map(lineSource) : searched.length ? searched : [factSource(latest)],
        },
        {
          label: billed ? 'Approved less billed' : 'Not found on any invoice',
          value: formatPesos(amount),
          sources: [factSource(latest), ...billedLines.map(lineSource)],
        },
      ],
    });
  }
}

export function runRules(data: Dataset, checked: Checked[]): Result {
  const findings: Finding[] = [];
  const unchecked = new Map<string, Unchecked>();
  const out: Out = {
    add: (f) => findings.push({ ...f, id: `${f.kind}|${f.key}` }),
    note: (clientId, subject, reason) => {
      const id = `${clientId}|${subject}`;
      unchecked.set(id, { id, clientId, subject, reason });
    },
  };
  const terms = new Terms(data, checked);
  const active = removeCredited(data.invoices);
  const duplicates = findDuplicates(active, terms, out);
  const lines = active.filter((l) => !duplicates.has(l.lineId));
  checkPrices(lines, terms, out);
  for (const { clientId } of data.clients) {
    checkTime(clientId, data, lines, terms, out);
    checkExtras(clientId, data, lines, terms, checked, out);
  }
  return { findings, unchecked: [...unchecked.values()] };
}
