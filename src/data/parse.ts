import Papa from 'papaparse';
import {
  clientsSchema, invoiceRowSchema, setSchema, timeRowSchema, type Client, type Dataset, type InvoiceRow,
  type SetInfo, type TimeRow,
} from './schemas.ts';

export type Problem = { file: string; row?: number; rule: string };
export type Parsed = { ok: true; data: Dataset } | { ok: false; problems: Problem[] };

const TIME_HEADER = 'entryId,clientId,date,person,chargeCode,jobCode,hours,billable,description';
const INVOICE_HEADER = 'lineId,invoiceNo,clientId,invoiceDate,serviceMonth,kind,chargeCode,jobCode,description,'
  + 'quantity,unitPrice,amount,creditsLineId';
const CHAT_LINE = /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\] .+ \((Agency|Client)\): .+$/;

type Row = Record<string, string>;
type Report = (file: string, rule: string, row?: number) => void;

function decimal(text: string | undefined, scale: number): number {
  return /^-?\d+(\.\d{1,2})?$/.test(text ?? '') ? Math.round(Number(text) * scale) : Number.NaN;
}

function readCsv(files: Record<string, string>, file: string, header: string, report: Report): Row[] {
  const text = files[file];
  if (text === undefined) {
    report(file, 'file is missing');
    return [];
  }
  const parsed = Papa.parse<Row>(text.trim(), { header: true, skipEmptyLines: true });
  if (parsed.meta.fields?.join(',') !== header) report(file, 'header does not match');
  for (const e of parsed.errors) report(file, `CSV error ${e.code}`, (e.row ?? 0) + 2);
  return parsed.data;
}

function readJson(files: Record<string, string>, file: string, report: Report): unknown {
  try {
    return JSON.parse(files[file] ?? '');
  } catch {
    report(file, files[file] === undefined ? 'file is missing' : 'not valid JSON');
    return undefined;
  }
}

function readTime(files: Record<string, string>, report: Report): TimeRow[] {
  const file = 'timesheets.csv';
  return readCsv(files, file, TIME_HEADER, report).flatMap((row, i) => {
    const parsed = timeRowSchema.safeParse({ ...row, minutes: decimal(row.hours, 60) });
    if (parsed.success) return [parsed.data];
    report(file, `${parsed.error.issues[0]!.path.join('.') || 'row'} is not valid`, i + 2);
    return [];
  });
}

function readInvoices(files: Record<string, string>, report: Report): InvoiceRow[] {
  const file = 'invoices.csv';
  return readCsv(files, file, INVOICE_HEADER, report).flatMap((row, i) => {
    const parsed = invoiceRowSchema.safeParse({
      ...row,
      quantityMinutes: decimal(row.quantity, 60),
      unitPrice: decimal(row.unitPrice, 100),
      amount: decimal(row.amount, 100),
    });
    if (!parsed.success) {
      report(file, `${parsed.error.issues[0]!.path.join('.') || 'row'} is not valid`, i + 2);
      return [];
    }
    return [parsed.data];
  });
}

function checkTime(rows: TimeRow[], set: SetInfo, clients: Set<string>, report: Report): void {
  const ids = new Set<string>();
  rows.forEach((r, i) => {
    const fail = (rule: string) => report('timesheets.csv', rule, i + 2);
    if (ids.has(r.entryId)) fail('entryId repeats');
    ids.add(r.entryId);
    if (!clients.has(r.clientId)) fail('unknown client');
    if (r.date < set.quarterStart || r.date > set.quarterEnd) fail('date outside the quarter');
    if (r.chargeCode === 'OVER') fail('OVER is for invoices only');
    if (r.jobCode && !r.jobCode.startsWith(`X-${r.clientId}-`)) fail('job code belongs to another client');
  });
}

function checkInvoices(rows: InvoiceRow[], set: SetInfo, clients: Set<string>, report: Report): void {
  const byId = new Map(rows.map((r) => [r.lineId, r]));
  const credited = new Set<string>();
  const ids = new Set<string>();
  rows.forEach((r, i) => {
    const fail = (rule: string) => report('invoices.csv', rule, i + 2);
    if (ids.has(r.lineId)) fail('lineId repeats');
    ids.add(r.lineId);
    if (!clients.has(r.clientId)) fail('unknown client');
    if (r.invoiceDate < set.quarterStart || r.invoiceDate > set.invoicesThrough) fail('invoice date out of range');
    if (r.serviceMonth < set.quarterStart.slice(0, 7) || r.serviceMonth > set.quarterEnd.slice(0, 7)) {
      fail('service month outside the quarter');
    }
    const timed = r.kind === 'hours' || r.kind === 'overage';
    if (timed && r.quantityMinutes % 15 !== 0) fail('time is not a multiple of 0.25');
    if ((r.kind === 'retainer' || r.kind === 'extra') && r.quantityMinutes !== 60) fail('quantity must be 1');
    if (r.amount !== Math.sign(r.unitPrice) * Math.floor((Math.abs(r.unitPrice) * r.quantityMinutes + 30) / 60)) {
      fail('amount is not quantity times unit price');
    }
    if (r.kind === 'retainer' && r.chargeCode !== 'RET') fail('retainer needs charge code RET');
    if (r.kind === 'overage' && r.chargeCode !== 'OVER') fail('overage needs charge code OVER');
    if (r.kind === 'hours' && (['', 'RET', 'OVER'].includes(r.chargeCode) || r.jobCode)) fail('hours need an hourly charge code');
    if (r.kind === 'extra' && (r.chargeCode || !r.jobCode.startsWith(`X-${r.clientId}-`))) fail('extra needs its client job code');
    if ((r.kind === 'retainer' || r.kind === 'overage') && r.jobCode) fail('job code not allowed here');
    if (r.kind !== 'credit') {
      if (r.creditsLineId) fail('only a credit may reverse a line');
      if (r.unitPrice <= 0) fail('price must be positive');
      return;
    }
    const target = byId.get(r.creditsLineId);
    const whole = target && target.kind !== 'credit' && target.clientId === r.clientId
      && target.quantityMinutes === r.quantityMinutes && target.unitPrice === -r.unitPrice;
    if (!whole) fail('credit does not reverse one whole line');
    if (credited.has(r.creditsLineId)) fail('line is credited twice');
    credited.add(r.creditsLineId);
  });
}

export function parseSet(raw: Record<string, string>): Parsed {
  const files = Object.fromEntries(Object.entries(raw)
    .map(([name, text]) => [name, text.replace(/^﻿/, '').replace(/\r\n/g, '\n')]));
  const problems: Problem[] = [];
  const report: Report = (file, rule, row) => problems.push(row === undefined ? { file, rule } : { file, row, rule });

  const set = setSchema.safeParse(readJson(files, 'set.json', report));
  const clients = clientsSchema.safeParse(readJson(files, 'clients.json', report));
  if (!set.success) report('set.json', 'does not match the format');
  if (!clients.success) report('clients.json', 'does not match the format');
  const time = readTime(files, report);
  const invoices = readInvoices(files, report);
  if (!set.success || !clients.success) return { ok: false, problems };

  const known = new Set(clients.data.map((c: Client) => c.clientId));
  if (known.size !== clients.data.length) report('clients.json', 'client id repeats');
  checkTime(time, set.data, known, report);
  checkInvoices(invoices, set.data, known, report);

  const docs: Record<string, string> = {};
  for (const [name, text] of Object.entries(files)) {
    const match = /^(contracts|chats)\/([A-Z]{3})(-a\d+)?\.md$/.exec(name);
    if (name.endsWith('.md') && (!match || !known.has(match[2]!) || (match[1] === 'chats' && match[3]))) {
      report(name, 'file name is not valid');
    }
    if (!match) continue;
    docs[name] = text;
    if (match[1] !== 'chats') continue;
    text.trimEnd().split('\n').forEach((l, i) => {
      if (l.trim() !== '' && !l.startsWith('#') && !CHAT_LINE.test(l)) report(name, 'not a chat message', i + 1);
    });
  }
  for (const id of known) {
    if (!docs[`contracts/${id}.md`]) report(`contracts/${id}.md`, 'file is missing');
    if (!docs[`chats/${id}.md`]) report(`chats/${id}.md`, 'file is missing');
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, data: { set: set.data, clients: clients.data, docs, time, invoices } };
}
