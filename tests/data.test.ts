import { describe, expect, test } from 'vitest';
import { parseSet } from '@/data/parse';
import { readFacts, runSchema } from '@/data/run';
import { readInputs } from '../scripts/lib/sets';

const good = () => readInputs('dev');
const problems = (change: (files: Record<string, string>) => void) => {
  const files = good();
  change(files);
  const parsed = parseSet(files);
  return parsed.ok ? [] : parsed.problems.map((p) => `${p.file}: ${p.rule}`);
};
const replace = (file: string, from: string | RegExp, to: string) => (files: Record<string, string>) => {
  const next = files[file]!.replace(from, to);
  expect(next).not.toBe(files[file]);
  files[file] = next;
};

test('the dev set parses, with any line endings', () => {
  expect(problems(() => {})).toEqual([]);
  expect(problems((f) => { for (const k of Object.keys(f)) f[k] = `﻿${f[k]!.replace(/\n/g, '\r\n')}`; })).toEqual([]);
});

describe('malformed input is named and refused', () => {
  test.each<[string, (files: Record<string, string>) => void, string]>([
    ['missing file', (f) => { delete f['timesheets.csv']; }, 'timesheets.csv: file is missing'],
    ['bad json', replace('set.json', '{', ''), 'set.json: not valid JSON'],
    ['not demo data', replace('set.json', 'true', 'false'), 'set.json: does not match the format'],
    ['header', replace('timesheets.csv', 'entryId', 'entry'), 'timesheets.csv: header does not match'],
    ['quarter hours', replace('timesheets.csv', /,DESIGN,,[\d.]+,yes/, ',DESIGN,,1.1,yes'), 'timesheets.csv: minutes is not valid'],
    ['outside the quarter', replace('timesheets.csv', '2026-07', '2026-06'), 'timesheets.csv: date outside the quarter'],
    ['unknown client', replace('timesheets.csv', ',MIR,', ',ZZZ,'), 'timesheets.csv: unknown client'],
    ['repeat id', replace('timesheets.csv', 'TE-002', 'TE-001'), 'timesheets.csv: entryId repeats'],
    ['amount', replace('invoices.csv', ',38,1500.00,57000.00', ',38,1500.00,57001.00'), 'invoices.csv: amount is not quantity times unit price'],
    ['retainer code', replace('invoices.csv', 'retainer,RET', 'retainer,DEV'), 'invoices.csv: retainer needs charge code RET'],
    ['credit target', replace('invoices.csv', /(credit,.*),LN-\d+/, '$1,LN-001'), 'invoices.csv: credit does not reverse one whole line'],
    ['chat line', replace('chats/MIR.md', '[2026-07-03 09:14] ', ''), 'chats/MIR.md: not a chat message'],
    ['file name', (f) => { f['chats/ABCD.md'] = 'x'; }, 'chats/ABCD.md: file name is not valid'],
    ['contract', (f) => { delete f['contracts/SOL.md']; }, 'contracts/SOL.md: file is missing'],
  ])('%s', (_, change, message) => {
    expect(problems(change)).toContain(message);
  });
  test('a retainer fee of 2 is refused', () => {
    expect(problems(replace('invoices.csv', 'Monthly retainer,1,60000.00,60000.00', 'Monthly retainer,2,60000.00,120000.00')))
      .toContain('invoices.csv: quantity must be 1');
  });
});

describe('facts from a run', () => {
  const parsed = parseSet(good());
  if (!parsed.ok) throw new Error('dev data is broken');
  const run = (facts: unknown[]) => runSchema.parse({
    setId: 'dev', date: 'd', cliVersion: 'v', model: 'm', promptHash: 'h', inputHashes: {}, calls: [{ clientId: 'MIR', facts }],
  });
  const quote = 'Design work (DESIGN) is billed at PHP 1,500.00 per hour from 1 January 2026.';
  const fact = { type: 'rate', chargeCode: 'DESIGN', amount: 1500, effectiveFrom: '2026-01-01', evidence: [{ file: 'contracts/MIR.md', quote }] };
  test('accepts a verified fact, ignoring null fields', () => {
    expect(readFacts(run([{ ...fact, jobCode: null, percent: null }]), parsed.data).accepted).toHaveLength(1);
  });
  test.each([
    ['quote not found', { ...fact, evidence: [{ file: 'contracts/MIR.md', quote: quote.replace('1,500', '1,600') }] }, 'quote not found in the file'],
    ['wrong amount', { ...fact, amount: 1600 }, 'amount not in quote'],
    ['another client', { ...fact, clientId: 'KAP' }, 'names another client'],
    ['wrong shape', { type: 'rate' }, 'does not match the fact format'],
    ['not an object', null, 'does not match the fact format'],
  ])('rejects %s and says why', (_, raw, reason) => {
    const result = readFacts(run([raw]), parsed.data);
    expect(result.accepted).toEqual([]);
    expect(result.rejected[0]!.reason).toBe(reason);
  });
});
