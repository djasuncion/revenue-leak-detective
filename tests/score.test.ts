import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { parseSet } from '@/data/parse';
import { readFacts, runSchema } from '@/data/run';
import { runRules, type Finding } from '@/engine/rules';
import { compare, evaluate, frozenHashes } from '../scripts/lib/score';
import { hashText } from '../scripts/lib/hash';
import { leakedStrings } from '../scripts/lib/leak';
import { expectedProblems, readExpected, readInputs } from '../scripts/lib/sets';

const expected = readExpected('dev');
const perfect = (): Finding[] => expected.leaks.map((l) => ({
  id: l.id, kind: l.kind, direction: l.direction, key: l.key, amount: l.amountCentavos as Finding['amount'],
  clientId: l.key.slice(0, 3), month: '2026-07', steps: [],
}));
const extra = (n: number) => perfect().slice(0, 1).map((f) => ({ ...f, key: `ZZZ|${n}` }))[0]!;

describe('compare', () => {
  test('a perfect result', () => {
    const s = compare(expected, perfect(), []);
    expect([s.found, s.missed, s.falseAlarms, s.amountError, s.pass]).toEqual([15, [], [], 0, true]);
  });
  test('13 found passes, 12 fails, and missed pesos are separate', () => {
    expect(compare(expected, perfect().slice(2), []).pass).toBe(true);
    const s = compare(expected, perfect().slice(3), []);
    expect([s.pass, s.missed.length, s.amountError]).toEqual([false, 3, 0]);
    expect(s.missedCentavos).toBe(expected.leaks.slice(0, 3).reduce((a, l) => a + l.amountCentavos, 0));
  });
  test('two false alarms pass, three fail', () => {
    expect(compare(expected, [...perfect(), extra(1), extra(2)], []).pass).toBe(true);
    expect(compare(expected, [...perfect(), extra(1), extra(2), extra(3)], []).pass).toBe(false);
  });
  test('a wrong direction or kind is a miss and a false alarm', () => {
    const flipped = perfect().map((f, i) => (i === 0 ? { ...f, direction: 'over' as const } : f));
    const s = compare(expected, flipped, []);
    expect([s.found, s.falseAlarms.length]).toEqual([14, 1]);
  });
  test('a wrong amount counts against planted pesos', () => {
    const planted = expected.leaks.reduce((a, l) => a + l.amountCentavos, 0);
    const off = (by: number) => perfect().map((f, i) => (i === 0 ? { ...f, amount: (f.amount + by) as Finding['amount'] } : f));
    expect(compare(expected, off(Math.floor(planted * 0.02)), []).pass).toBe(true);
    expect(compare(expected, off(Math.floor(planted * 0.02) + 1), []).pass).toBe(false);
    expect(compare(expected, off(-100), []).amountErrorCentavos).toBe(100);
  });
});

describe('stages', () => {
  let root = '';
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const stage = (value: string) => write('eval/stage.json', JSON.stringify({ stage: value }));
  const holdoutCopy = () => {
    cpSync('data/dev', join(root, 'eval/holdout'), { recursive: true });
    write('eval/holdout/expected.json', JSON.stringify({ ...expected, setId: 'holdout' }));
    write('eval/holdout/set.json', readFileSync('data/dev/set.json', 'utf8').replace('"dev"', '"holdout"'));
    const run = JSON.parse(readFileSync('data/runs/dev/extraction.json', 'utf8')) as { setId: string };
    write('eval/runs/holdout/extraction.json', JSON.stringify({ ...run, setId: 'holdout' }));
  };
  const freeze = () => write('eval/freeze.json', JSON.stringify(frozenHashes(root)));
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'rld-test-'));
    cpSync('data/dev', join(root, 'data/dev'), { recursive: true });
    cpSync('data/runs', join(root, 'data/runs'), { recursive: true });
    cpSync('prompts', join(root, 'prompts'), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('setup scores nothing and refuses to hide a run', () => {
    stage('setup');
    expect(evaluate(root).code).toBe(1);
    rmSync(join(root, 'data/runs'), { recursive: true });
    expect(evaluate(root)).toMatchObject({ code: 0, lines: ['Stage setup: not scored.'] });
  });
  test('dev passes on the committed run and needs it', () => {
    stage('dev');
    expect(evaluate(root).code).toBe(0);
    rmSync(join(root, 'data/runs'), { recursive: true });
    expect(evaluate(root).code).toBe(1);
  });
  test('dev refuses a run made from other documents, or with too few facts', () => {
    stage('dev');
    const path = 'data/runs/dev/extraction.json';
    const run = JSON.parse(readFileSync(path, 'utf8')) as { calls: { facts: unknown[] }[] };
    write(path, JSON.stringify({ ...run, calls: run.calls.map((c) => ({ ...c, facts: [] })) }));
    expect(evaluate(root).code).toBe(1);
    write(path, JSON.stringify({ ...run, inputHashes: { 'chats/MIR.md': hashText('other') } }));
    expect(evaluate(root).lines[0]).toContain('different documents');
    write(path, JSON.stringify({ ...run, inputHashes: {} }));
    expect(evaluate(root).lines[0]).toContain('different documents');
    write(path, JSON.stringify({ ...run, calls: run.calls.slice(1) }));
    expect(evaluate(root).lines[0]).toContain('one call per client');
    write(path, JSON.stringify({ ...run, promptHash: 'x' }));
    expect(evaluate(root).lines[0]).toContain('different prompt');
  });
  test('a holdout run cannot sit behind the dev stage', () => {
    stage('dev');
    write('eval/runs/holdout/extraction.json', '{}');
    expect(evaluate(root).code).toBe(1);
  });
  test('holdout needs its run, a freeze, and unchanged frozen files', () => {
    stage('holdout');
    expect(evaluate(root).lines[0]).toContain('needs eval/runs/holdout');
    holdoutCopy();
    expect(evaluate(root).lines[0]).toContain('needs eval/freeze.json');
    freeze();
    expect(evaluate(root).code).toBe(0);
    write('prompts/extract.md', 'changed');
    expect(evaluate(root).lines[0]).toContain('frozen files changed');
    cpSync('prompts', join(root, 'prompts'), { recursive: true });
    write('prompts/extra.md', 'new');
    expect(evaluate(root).lines[0]).toContain('frozen files changed');
  });
  test('holdout score lines give counts only', () => {
    stage('holdout');
    holdoutCopy();
    const run = JSON.parse(readFileSync(join(root, 'eval/runs/holdout/extraction.json'), 'utf8')) as { calls: object[] };
    write('eval/runs/holdout/extraction.json', JSON.stringify({ ...run, calls: run.calls.map((c) => ({ ...c, facts: [] })) }));
    freeze();
    const result = evaluate(root);
    expect(result.code).toBe(1);
    const at = result.lines.indexOf('holdout: FAIL');
    expect(result.lines.slice(at).join('\n')).not.toMatch(/[A-Z]{3}\|/);
  });
  test('missing or unknown stage fails', () => {
    expect(evaluate(root).code).toBe(1);
    stage('done');
    expect(evaluate(root).code).toBe(1);
  });
});

test('the leak check counts answer text in built files', () => {
  const root = mkdtempSync(join(tmpdir(), 'rld-leak-'));
  cpSync('data/dev', join(root, 'data/dev'), { recursive: true });
  mkdirSync(join(root, 'out/chunks'), { recursive: true });
  writeFileSync(join(root, 'out/chunks/a.js'), readFileSync('data/dev/chats/MIR.md', 'utf8'));
  expect(leakedStrings(root)).toBe(0);
  const why = expected.leaks.find((l) => l.why.length >= 20)!.why;
  writeFileSync(join(root, 'out/chunks/b.js'), why);
  expect(leakedStrings(root)).toBe(1);
  writeFileSync(join(root, 'out/chunks/c.js'), '{"amountCentavos":1}');
  expect(leakedStrings(root)).toBe(2);

  mkdirSync(join(root, 'eval/holdout/chats'), { recursive: true });
  const hidden = 'a made-up hidden line that is long enough to be checked';
  writeFileSync(join(root, 'eval/holdout/chats/ZZZ.md'), hidden);
  writeFileSync(join(root, 'eval/holdout/expected.json'), '{ broken secret');
  writeFileSync(join(root, 'out/chunks/d.js'), hidden);
  writeFileSync(join(root, 'eval/stage.json'), '{"stage":"dev"}');
  expect(leakedStrings(root)).toBe(2);
  writeFileSync(join(root, 'eval/stage.json'), '{"stage":"holdout"}');
  expect(() => leakedStrings(root)).toThrow(/^the holdout answer file could not be read$/);
  writeFileSync(join(root, 'eval/holdout/expected.json'), '{"leaks":[],"traps":[]}');
  expect(leakedStrings(root)).toBe(3);
  rmSync(root, { recursive: true, force: true });
});

test('a broken answer file is never quoted in the error', () => {
  const root = mkdtempSync(join(tmpdir(), 'rld-answers-'));
  mkdirSync(join(root, 'eval/holdout'), { recursive: true });
  for (const text of ['{ "secret": tru', '{"setId":"secret"}']) {
    writeFileSync(join(root, 'eval/holdout/expected.json'), text);
    expect(() => readExpected('holdout', root)).toThrow(/^holdout expected\.json is missing or does not match the format$/);
  }
  rmSync(root, { recursive: true, force: true });
});

test('composition rules', () => {
  expect(expectedProblems(expected, 'dev', 5)).toEqual([]);
  expect(expectedProblems({ ...expected, leaks: expected.leaks.slice(1) }, 'dev', 5)).not.toEqual([]);
  expect(expectedProblems(expected, 'holdout', 5)).toContain('setId does not match');
});

test('dev invariants: sources on every step, and no peso counted twice', () => {
  const parsed = parseSet(readInputs('dev'));
  if (!parsed.ok) throw new Error('dev data is broken');
  const run = runSchema.parse(JSON.parse(readFileSync('data/runs/dev/extraction.json', 'utf8')));
  const { findings } = runRules(parsed.data, readFacts(run, parsed.data).accepted);
  expect(findings.every((f) => f.steps.length > 0 && f.steps.every((s) => s.sources.length > 0))).toBe(true);
  expect(new Set(findings.map((f) => f.id)).size).toBe(findings.length);
  const duplicates = new Set(findings.filter((f) => f.kind === 'duplicate_bill').map((f) => f.key));
  const priced = findings.filter((f) => f.kind === 'wrong_rate' || f.kind === 'missed_increase').map((f) => f.key);
  expect(new Set(priced).size).toBe(priced.length);
  expect(priced.some((key) => duplicates.has(key))).toBe(false);
});
