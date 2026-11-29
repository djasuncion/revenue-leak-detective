import type { Fact } from '@/data/schemas';
import { toCentavos } from './money.ts';

export type Located = { file: string; quote: string; start: number; end: number; line: number };
export type Checked = { fact: Fact; located: Located[] };
export type Rejected = { fact: Fact; reason: string };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const MESSAGE = /^\[(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}\] /;

const amounts = (text: string) =>
  [...text.matchAll(/PHP (\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?(?![\d]|,\d|\.\d)/g)]
    .map((m) => toCentavos(Number(`${m[1]!.replace(/,/g, '')}${m[2] ?? ''}`)));
const percents = (text: string) => [...text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)%/g)].map((m) => Number(m[1]));
const hours = (text: string) => [...text.matchAll(/(?<![\d.,])(\d+(?:\.\d+)?) hours?\b/g)].map((m) => Number(m[1]));
const dates = (text: string) =>
  [...text.matchAll(/\b(\d{1,2}) ([A-Z][a-z]+) (\d{4})\b/g)].flatMap((m) => {
    const month = MONTHS.indexOf(m[2]!) + 1;
    return month ? [`${m[3]}-${String(month).padStart(2, '0')}-${m[1]!.padStart(2, '0')}`] : [];
  });
const hasCode = (text: string, code: string) =>
  new RegExp(`(?<![A-Z0-9_-])${code}(?![A-Z0-9_]|-[A-Z0-9])`).test(text);

export function isChat(file: string): boolean {
  return file.startsWith('chats/');
}

function ownFile(file: string, clientId: string): boolean {
  return file === `chats/${clientId}.md` || new RegExp(`^contracts/${clientId}(-a\\d+)?\\.md$`).test(file);
}

function locate(docs: Record<string, string>, file: string, quote: string): Located | string {
  const text = Object.hasOwn(docs, file) ? docs[file] : undefined;
  if (text === undefined) return `unknown file ${file}`;
  if (quote.trim() === '') return 'quote is empty';
  const start = text.indexOf(quote);
  if (start < 0) return 'quote not found in the file';
  if (text.indexOf(quote, start + 1) >= 0) return 'quote occurs more than once';
  if (isChat(file) ? quote.includes('\n') : /\n[ \t]*\n/.test(quote)) return 'quote crosses a message or paragraph';
  return { file, quote, start, end: start + quote.length, line: text.slice(0, start).split('\n').length };
}

function messageDate(docs: Record<string, string>, at: Located): string | undefined {
  if (!isChat(at.file)) return undefined;
  const text = docs[at.file]!;
  const lineStart = at.start === 0 ? 0 : text.lastIndexOf('\n', at.start - 1) + 1;
  return MESSAGE.exec(text.slice(lineStart))?.[1];
}

function problem(fact: Fact, located: Located[], docs: Record<string, string>): string | undefined {
  const text = located.map((l) => l.quote).join('\n');
  const messages = located.flatMap((l) => messageDate(docs, l) ?? []);
  const known = [...messages, ...dates(text)];
  const needAmount = (value: number) => (amounts(text).includes(toCentavos(value)) ? undefined : 'amount not in quote');
  const needCode = (code: string) => (hasCode(text, code) ? undefined : `code ${code} not in quote`);
  const needHours = (value: number) => (hours(text).includes(value) ? undefined : 'hours not in quote');
  const needDate = (value: string) => (dates(text).includes(value) ? undefined : 'effective date not in quote');
  const needMonth = (value: string) =>
    (known.some((d) => d.startsWith(value)) || known.some((d) => d.startsWith(value.slice(0, 5))) && new RegExp(`\\b${MONTHS[Number(value.slice(5)) - 1]}\\b`).test(text)
      ? undefined : 'waiver month not in quote');
  switch (fact.type) {
    case 'rate':
      return needCode(fact.chargeCode) ?? needAmount(fact.amount) ?? needDate(fact.effectiveFrom);
    case 'retainer':
      return needAmount(fact.monthlyFee) ?? needHours(fact.includedHours) ?? needAmount(fact.overageRate)
        ?? needDate(fact.effectiveFrom);
    case 'increase':
      if (fact.newAmount != null) {
        return needCode(fact.chargeCode) ?? needDate(fact.effectiveFrom) ?? needAmount(fact.newAmount);
      }
      return needCode(fact.chargeCode) ?? needDate(fact.effectiveFrom)
        ?? (percents(text).includes(fact.percent!) ? undefined : 'percent not in quote');
    case 'notice':
      return needCode(fact.chargeCode) ?? needDate(fact.effectiveFrom);
    case 'cap':
      return needCode(fact.chargeCode) ?? needHours(fact.maxHours);
    case 'extra':
      return needCode(fact.jobCode) ?? (fact.status === 'approved' ? needAmount(fact.amount!) : undefined)
        ?? (known.includes(fact.date) ? undefined : 'date is not the message date or a quoted date');
    case 'waiver':
      return needCode((fact.target === 'job' ? fact.jobCode : fact.chargeCode)!)
        ?? needMonth(fact.fromMonth) ?? needMonth(fact.toMonth);
  }
}

function check(fact: Fact, docs: Record<string, string>): Checked | string {
  const located: Located[] = [];
  for (const { file, quote } of fact.evidence) {
    if (!ownFile(file, fact.clientId)) return 'quote is not from this client';
    const result = locate(docs, file, quote);
    if (typeof result === 'string') return result;
    located.push(result);
  }
  return problem(fact, located, docs) ?? { fact, located };
}

export function checkFacts(facts: Fact[], docs: Record<string, string>): { accepted: Checked[]; rejected: Rejected[] } {
  const accepted: Checked[] = [];
  const rejected: Rejected[] = [];
  const ids = new Set<string>();
  for (const fact of facts) {
    const result = ids.has(fact.id) ? 'fact id used twice' : check(fact, docs);
    ids.add(fact.id);
    if (typeof result === 'string') rejected.push({ fact, reason: result });
    else accepted.push(result);
  }
  return { accepted, rejected };
}
