import { describe, expect, test } from 'vitest';
import type { Dataset, Fact, InvoiceRow, TimeRow } from '@/data/schemas';
import type { Checked } from '@/engine/quote-check';
import { previousMonth, runRules } from '@/engine/rules';

const C = 'TST';
let n = 0;
const evidence = [{ file: `contracts/${C}.md`, quote: 'q' }];
const base = () => ({ id: `f${++n}`, clientId: C, evidence });
const rate = (amount: number, effectiveFrom = '2026-01-01', chargeCode = 'DEV'): Fact =>
  ({ ...base(), type: 'rate', chargeCode, amount, effectiveFrom });
const retainer = (extra: Partial<Extract<Fact, { type: 'retainer' }>> = {}): Fact => ({
  ...base(), type: 'retainer', monthlyFee: 20000, includedHours: 10, rollover: 'none', overageRate: 1000,
  effectiveFrom: '2026-01-01', ...extra,
});
const increase = (extra: Partial<Extract<Fact, { type: 'increase' }>> = {}): Fact => ({
  ...base(), type: 'increase', chargeCode: 'DEV', percent: 10, effectiveFrom: '2026-08-01', conditional: false, ...extra,
});
const notice = (effectiveFrom = '2026-08-01'): Fact => ({ ...base(), type: 'notice', chargeCode: 'DEV', effectiveFrom });
const cap = (maxHours: number): Fact => ({ ...base(), type: 'cap', chargeCode: 'DEV', maxHours });
const job = (status: 'approved' | 'declined' | 'cancelled' | 'included', date: string, amount: number | null = 5000): Fact =>
  ({ ...base(), type: 'extra', jobCode: 'X-TST-01', status, date, amount });
const waive = (target: 'increase' | 'charge' | 'job', code: string, fromMonth: string, toMonth = fromMonth): Fact => ({
  ...base(), type: 'waiver', target, fromMonth, toMonth,
  chargeCode: target === 'job' ? null : code, jobCode: target === 'job' ? code : null,
});
const time = (date: string, hours: number, chargeCode = 'DEV', billable: 'yes' | 'no' = 'yes'): TimeRow => ({
  entryId: `t${++n}`, clientId: C, date, person: 'P', chargeCode, jobCode: '', minutes: hours * 60, billable, description: '',
});
const line = (extra: Partial<InvoiceRow> & { hours?: number } = {}): InvoiceRow => {
  const { hours = 1, ...rest } = extra;
  const row: InvoiceRow = {
    lineId: `l${++n}`, invoiceNo: `INV-${n}`, clientId: C, invoiceDate: '2026-08-05', serviceMonth: '2026-07',
    kind: 'hours', chargeCode: 'DEV', jobCode: '', description: '', quantityMinutes: hours * 60, unitPrice: 100000,
    amount: 0, creditsLineId: '', ...rest,
  };
  return { ...row, amount: Math.round((row.unitPrice * row.quantityMinutes) / 60) };
};
const retLine = (extra: Partial<InvoiceRow> = {}) => line({ kind: 'retainer', chargeCode: 'RET', unitPrice: 2000000, ...extra });
const overLine = (hours: number, extra: Partial<InvoiceRow> = {}) =>
  line({ kind: 'overage', chargeCode: 'OVER', hours, unitPrice: 100000, ...extra });
const extraLine = (extra: Partial<InvoiceRow> = {}) =>
  line({ kind: 'extra', chargeCode: '', jobCode: 'X-TST-01', unitPrice: 500000, ...extra });

function run(facts: Fact[], rows: TimeRow[], invoices: InvoiceRow[], starts: Record<string, [string, number]> = {}) {
  const data: Dataset = {
    set: { setId: 'dev', agency: 'A', demoData: true, quarterStart: '2026-07-01', quarterEnd: '2026-09-30', invoicesThrough: '2026-10-31' },
    clients: [{ clientId: C, name: 'Test' }], docs: {}, time: rows, invoices,
  };
  const checked: Checked[] = facts.map((fact, i) => {
    const [file, start] = starts[fact.id] ?? [`contracts/${C}.md`, i];
    return { fact, located: [{ file, quote: 'q', start, end: start + 1, line: 1 }] };
  });
  return runRules(data, checked);
}
const brief = (result: ReturnType<typeof run>) => result.findings.map((f) => `${f.kind}/${f.direction}/${f.key}/${f.amount}`);

describe('unbilled hours', () => {
  test('finds the gap at the effective price, with a source on every step', () => {
    const result = run([rate(1000)], [time('2026-07-01', 3), time('2026-07-31', 2.25)], [line({ hours: 4 })]);
    expect(brief(result)).toEqual([`unbilled_hours/under/TST|2026-07|DEV/125000`]);
    expect(result.findings[0]!.steps.every((s) => s.sources.length > 0)).toBe(true);
  });
  test('nothing when billed exactly, late, over, or non-billable', () => {
    expect(run([rate(1000)], [time('2026-07-01', 1)], [line({ invoiceDate: '2026-10-30' })]).findings).toEqual([]);
    expect(run([rate(1000)], [time('2026-07-01', 1)], [line({ hours: 2 })]).findings).toEqual([]);
    expect(run([rate(1000)], [time('2026-07-01', 1, 'DEV', 'no')], []).findings).toEqual([]);
  });
  test('a cap limits chargeable time', () => {
    expect(run([rate(1000), cap(4)], [time('2026-07-01', 9)], [line({ hours: 4 })]).findings).toEqual([]);
    expect(brief(run([rate(1000), cap(4)], [time('2026-07-01', 9)], [line({ hours: 3 })])))
      .toEqual(['unbilled_hours/under/TST|2026-07|DEV/100000']);
  });
  test('a charge waiver covers only its months', () => {
    const facts = [rate(1000), waive('charge', 'DEV', '2026-07')];
    expect(brief(run(facts, [time('2026-07-01', 1), time('2026-08-01', 1)], [])))
      .toEqual(['unbilled_hours/under/TST|2026-08|DEV/100000']);
  });
  test('unknown or conflicting terms are never zero', () => {
    expect(run([], [time('2026-07-01', 1)], []).unchecked).toHaveLength(1);
    expect(run([rate(1000), rate(1100)], [time('2026-07-01', 1)], []).unchecked).toHaveLength(1);
    const caps = run([rate(1000), cap(4), cap(5)], [time('2026-07-01', 9)], []);
    expect([caps.findings.length, caps.unchecked.length]).toEqual([0, 1]);
  });
});

describe('prices', () => {
  const august = (unitPrice: number) => line({ serviceMonth: '2026-08', unitPrice });
  const aug = [time('2026-08-03', 1)];
  test('old price after an increase is a missed increase', () => {
    const invoice = august(100000);
    expect(brief(run([rate(1000), increase()], aug, [invoice])))
      .toEqual([`missed_increase/under/TST|${invoice.lineId}/10000`]);
  });
  test('a price replaced by an amended rate is a wrong rate', () => {
    const invoice = august(100000);
    expect(brief(run([rate(1000), rate(1200, '2026-08-01')], aug, [invoice])))
      .toEqual([`wrong_rate/under/TST|${invoice.lineId}/20000`]);
  });
  test('overbilling is over', () => {
    const invoice = line({ unitPrice: 105000 });
    expect(brief(run([rate(1000)], [time('2026-07-01', 1)], [invoice])))
      .toEqual([`wrong_rate/over/TST|${invoice.lineId}/5000`]);
  });
  test('an increase before a newer base does not apply to it', () => {
    const facts = [rate(1000), increase({ effectiveFrom: '2026-07-01' }), rate(1200, '2026-08-01')];
    expect(run(facts, aug, [august(120000)]).findings).toEqual([]);
  });
  test('increases compound in date order, half up', () => {
    const facts = [rate(1000.05), increase({ effectiveFrom: '2026-07-01' }), increase({ newAmount: 1500, percent: null })];
    expect(run(facts, aug, [august(150000)]).findings).toEqual([]);
    const two = [rate(1000), increase(), increase({ effectiveFrom: '2026-07-01', percent: 5 })];
    expect(run(two, aug, [august(115500)]).findings).toEqual([]);
  });
  test('a conditional increase needs a notice', () => {
    const facts = [rate(1000), increase({ conditional: true })];
    expect(run(facts, aug, [august(100000)]).findings).toEqual([]);
    expect(run([...facts, notice()], aug, [august(100000)]).findings).toHaveLength(1);
    expect(run([...facts, notice('2026-09-01')], aug, [august(100000)]).findings).toEqual([]);
  });
  test('a waived increase is skipped, then applies', () => {
    const facts = [rate(1000), increase(), waive('increase', 'DEV', '2026-08')];
    const rows = [...aug, time('2026-09-01', 1)];
    const september = line({ serviceMonth: '2026-09' });
    expect(brief(run(facts, rows, [august(100000), september])))
      .toEqual([`missed_increase/under/TST|${september.lineId}/10000`]);
  });
  test('conflicting increases and lines without a price are unchecked', () => {
    expect(run([rate(1000), increase(), increase({ percent: 12 })], [], [august(100000)]).unchecked).toHaveLength(1);
    expect(run([], [], [line()]).unchecked).toHaveLength(1);
  });
  test('retainer fees use the RET price and overage the OVER price', () => {
    const fee = retLine({ unitPrice: 1900000 });
    const over = overLine(2, { unitPrice: 90000 });
    expect(brief(run([retainer()], [time('2026-07-01', 12, 'RET')], [fee, over]))).toEqual([
      `wrong_rate/under/TST|${fee.lineId}/100000`, `wrong_rate/under/TST|${over.lineId}/20000`,
    ]);
    const raised = retLine({ serviceMonth: '2026-08' });
    expect(brief(run([retainer(), increase({ chargeCode: 'RET' })], [], [raised])))
      .toEqual([`missed_increase/under/TST|${raised.lineId}/200000`]);
  });
});

test('a raised price shows where it started and each change', () => {
  const result = run([rate(1000), increase()], [time('2026-08-03', 1)], [line({ serviceMonth: '2026-08' })]);
  expect(result.findings[0]!.steps.map((s) => s.value)).toEqual(
    ['PHP 1,000.00', 'PHP 1,100.00', 'PHP 1,100.00', 'PHP 1,000.00', 'PHP 100.00']);
});

describe('retainer overage', () => {
  test('time beyond included time, less billed overage', () => {
    expect(brief(run([retainer()], [time('2026-07-01', 13, 'RET')], [overLine(1)])))
      .toEqual(['over_retainer/under/TST|2026-07|RET/200000']);
    expect(run([retainer()], [time('2026-07-01', 10, 'RET')], []).findings).toEqual([]);
  });
  test('each month of hours is shown on its own step', () => {
    const july = time('2026-07-01', 2, 'RET');
    const august = time('2026-08-01', 20, 'RET');
    const { steps } = run([retainer({ rollover: 'next_month' })], [july, august], []).findings.find((f) => f.month === '2026-08')!;
    const rowsOf = (label: string) => steps.find((s) => s.label.startsWith(label))!.sources.filter((s) => s.type === 'time').map((s) => s.id);
    expect(rowsOf('Time logged on the retainer')).toEqual([august.entryId]);
    expect(rowsOf('Time beyond the retainer')).toEqual([august.entryId]);
    expect(rowsOf('Unused hours carried')).toEqual([july.entryId]);
  });
  test('rollover carries one month and not into the first', () => {
    const facts = [retainer({ rollover: 'next_month' })];
    expect(run(facts, [time('2026-07-01', 6, 'RET'), time('2026-08-01', 14, 'RET')], []).findings).toEqual([]);
    expect(brief(run(facts, [time('2026-07-01', 2, 'RET'), time('2026-08-01', 10, 'RET'), time('2026-09-01', 12, 'RET')], [])))
      .toEqual(['over_retainer/under/TST|2026-09|RET/200000']);
    expect(brief(run(facts, [time('2026-06-01', 1, 'RET'), time('2026-07-01', 11, 'RET')], [])))
      .toContain('over_retainer/under/TST|2026-07|RET/100000');
    const started = [retainer({ rollover: 'next_month', effectiveFrom: '2026-08-01' })];
    expect(brief(run(started, [time('2026-08-01', 11, 'RET')], []))).toEqual(['over_retainer/under/TST|2026-08|RET/100000']);
  });
  test('conflicting terms in the month before are unchecked, not zero', () => {
    const facts = [retainer(), retainer({ includedHours: 12 }), retainer({ rollover: 'next_month', effectiveFrom: '2026-08-01' })];
    const result = run(facts, [time('2026-08-01', 13, 'RET')], []);
    expect([result.findings.length, result.unchecked.length]).toEqual([0, 1]);
  });
  test('missing or conflicting terms are unchecked', () => {
    expect(run([], [time('2026-07-01', 11, 'RET')], []).unchecked).toHaveLength(1);
    expect(run([retainer(), retainer({ includedHours: 12 })], [time('2026-07-01', 13, 'RET')], []).unchecked).toHaveLength(1);
  });
});

describe('duplicates and credits', () => {
  test('a repeated retainer or extra is a duplicate', () => {
    const first = retLine();
    const again = retLine({ invoiceDate: '2026-08-20' });
    expect(brief(run([retainer()], [], [again, first]))).toEqual([`duplicate_bill/over/TST|${again.lineId}/2000000`]);
  });
  test('a credited duplicate is settled', () => {
    const again = retLine();
    const credit = { ...again, lineId: 'cr', kind: 'credit' as const, unitPrice: -again.unitPrice, amount: -again.amount, creditsLineId: again.lineId };
    expect(run([retainer()], [], [retLine(), again, credit]).findings).toEqual([]);
  });
  test('equal time lines are split billing when the time supports them', () => {
    expect(run([rate(1000)], [time('2026-07-01', 2)], [line(), line()]).findings).toEqual([]);
    const again = line();
    expect(brief(run([rate(1000)], [time('2026-07-01', 1)], [line({ lineId: 'a' }), again])))
      .toEqual([`duplicate_bill/over/TST|${again.lineId}/100000`]);
  });
  test('a duplicate does not hide unbilled time or a wrong price twice', () => {
    const again = line({ unitPrice: 90000 });
    const first = line({ unitPrice: 90000, lineId: 'a' });
    expect(brief(run([rate(1000)], [time('2026-07-01', 1)], [first, again])).sort())
      .toEqual([`duplicate_bill/over/TST|${again.lineId}/90000`, 'wrong_rate/under/TST|a/10000']);
  });
  test('a repeated overage line can reach the carried hours', () => {
    const facts = [retainer({ rollover: 'next_month' })];
    const july = time('2026-07-01', 8, 'RET');
    const rows = [july, time('2026-08-01', 13, 'RET')];
    const result = run(facts, rows, [overLine(1, { serviceMonth: '2026-08', lineId: 'a' }), overLine(1, { serviceMonth: '2026-08', lineId: 'b' })]);
    const duplicate = result.findings.find((f) => f.kind === 'duplicate_bill')!;
    expect(duplicate.steps.some((s) => s.sources.some((x) => x.id === july.entryId))).toBe(true);
  });
  test('repeated overage, and repeats that cannot be checked', () => {
    const again = overLine(1);
    expect(brief(run([retainer()], [time('2026-07-01', 11, 'RET')], [overLine(1, { lineId: 'a' }), again])))
      .toEqual([`duplicate_bill/over/TST|${again.lineId}/100000`]);
    const result = run([], [], [overLine(1), overLine(1)]);
    expect(result.findings).toEqual([]);
    expect(result.unchecked.some((u) => u.subject.includes('repeated'))).toBe(true);
  });
});

describe('extras', () => {
  test('approved and unbilled or part billed', () => {
    expect(brief(run([job('approved', '2026-07-10')], [], []))).toEqual(['unbilled_extra/under/TST|X-TST-01/500000']);
    expect(brief(run([job('approved', '2026-07-10')], [], [extraLine({ unitPrice: 300000 })])))
      .toEqual(['unbilled_extra/under/TST|X-TST-01/200000']);
  });
  test('billed, later changed, or waived', () => {
    expect(run([job('approved', '2026-07-10')], [], [extraLine()]).findings).toEqual([]);
    for (const status of ['cancelled', 'included', 'declined'] as const) {
      expect(run([job(status, '2026-07-12', null), job('approved', '2026-07-10')], [], []).findings).toEqual([]);
    }
    expect(run([job('approved', '2026-07-10'), waive('job', 'X-TST-01', '2026-07')], [], []).findings).toEqual([]);
  });
  test('same-day statements follow document order, or are unchecked across files', () => {
    const facts = [job('approved', '2026-07-10'), job('cancelled', '2026-07-10', null)];
    expect(run(facts, [], []).findings).toEqual([]);
    const across = run(facts, [], [], { [facts[1]!.id]: ['chats/TST.md', 5] });
    expect([across.findings.length, across.unchecked.length]).toEqual([0, 1]);
  });
  test('an invoice after the cutoff does not count', () => {
    expect(run([job('approved', '2026-07-10')], [], [extraLine({ invoiceDate: '2026-11-01' })]).findings).toHaveLength(1);
  });
});

test('previousMonth crosses years', () => {
  expect([previousMonth('2026-01'), previousMonth('2026-08')]).toEqual(['2025-12', '2026-07']);
});
