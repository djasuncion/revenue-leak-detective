import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseSet } from '../../src/data/parse.ts';
import { readFacts, runSchema } from '../../src/data/run.ts';
import type { Finding, Unchecked } from '../../src/engine/rules.ts';
import { runRules } from '../../src/engine/rules.ts';
import { hashText } from './hash.ts';
import { promptHash } from './request.ts';
import { expectedProblems, readExpected, readInputs, runFile, type Expected, type SetId } from './sets.ts';

export const MARKS = { found: 13, falseAlarms: 2, amountError: 0.02 };
const STAGES = ['setup', 'dev', 'holdout'] as const;
export const FREEZE_FILE = 'eval/freeze.json';
export const FROZEN = ['prompts', 'src/data', 'src/engine', 'scripts', 'package-lock.json', 'eval/holdout'];

export type Score = {
  setId: SetId; leaks: number; found: number; missed: string[]; falseAlarms: string[]; unchecked: number;
  amountErrorCentavos: number; missedCentavos: number; plantedCentavos: number; amountError: number; pass: boolean;
  factsAccepted: number; factsRejected: number;
};

export function compare(expected: Expected, findings: Finding[], unchecked: Unchecked[]): Omit<Score, 'setId' | 'factsAccepted' | 'factsRejected'> {
  const id = (f: { kind: string; direction: string; key: string }) => `${f.kind}/${f.direction}/${f.key}`;
  const byId = new Map(findings.map((f) => [id(f), f]));
  const wanted = new Set(expected.leaks.map(id));
  const missed = expected.leaks.filter((l) => !byId.has(id(l)));
  const falseAlarms = findings.filter((f) => !wanted.has(id(f))).map(id);
  const found = expected.leaks.filter((l) => byId.has(id(l)));
  const total = (leaks: Expected['leaks']) => leaks.reduce((a, l) => a + l.amountCentavos, 0);
  const error = found.reduce((a, l) => a + Math.abs(byId.get(id(l))!.amount - l.amountCentavos), 0);
  const amountError = error / total(expected.leaks);
  return {
    leaks: expected.leaks.length, found: found.length, missed: missed.map(id), falseAlarms, unchecked: unchecked.length,
    amountErrorCentavos: error, missedCentavos: total(missed), plantedCentavos: total(expected.leaks), amountError,
    pass: found.length >= MARKS.found && falseAlarms.length <= MARKS.falseAlarms && amountError <= MARKS.amountError,
  };
}

export function frozenHashes(root: string): Record<string, string> {
  const hashes: Record<string, string> = {};
  const walk = (path: string) => {
    const full = join(root, path);
    if (!existsSync(full)) return;
    const entries = path.endsWith('.json') ? undefined : readdirSync(full, { withFileTypes: true });
    if (!entries) hashes[path] = hashText(readFileSync(full, 'utf8'));
    else for (const e of entries) {
      const child = `${path}/${e.name}`;
      if (e.isDirectory()) walk(child);
      else hashes[child] = hashText(readFileSync(join(root, child), 'utf8'));
    }
  };
  FROZEN.forEach(walk);
  return hashes;
}

export function sameHashes(a: Record<string, string>, b: Record<string, string>): boolean {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((f) => a[f] === b[f]);
}

export function scoreSet(id: SetId, root: string): Score {
  const parsed = parseSet(readInputs(id, root));
  if (!parsed.ok) throw new Error(`${id} data breaks the contract (${parsed.problems.length} problems)`);
  const expected = readExpected(id, root);
  const problems = expectedProblems(expected, id, parsed.data.clients.length);
  if (problems.length) throw new Error(`${id} expected.json: ${problems.join('; ')}`);
  const run = runSchema.parse(JSON.parse(readFileSync(join(root, runFile(id)), 'utf8')));
  if (run.setId !== id) throw new Error(`${id} extraction belongs to another set`);
  const inputs = readInputs(id, root);
  const docs = Object.fromEntries(Object.keys(parsed.data.docs).map((f) => [f, hashText(inputs[f]!)]));
  if (!sameHashes(docs, run.inputHashes)) throw new Error(`${id} extraction was made from different documents`);
  if (run.promptHash !== promptHash(root)) throw new Error(`${id} extraction was made with a different prompt`);
  const called = run.calls.map((c) => c.clientId).sort().join();
  if (called !== parsed.data.clients.map((c) => c.clientId).sort().join()) throw new Error(`${id} extraction needs one call per client`);
  const { accepted, rejected } = readFacts(run, parsed.data);
  const result = runRules(parsed.data, accepted);
  const score = compare(expected, result.findings, result.unchecked);
  return { setId: id, ...score, factsAccepted: accepted.length, factsRejected: rejected.length };
}

export function evaluate(root: string): { code: number; lines: string[]; scores: Score[] } {
  const fail = (line: string, scores: Score[] = []) => ({ code: 1, lines: [line], scores });
  const has = (path: string) => existsSync(join(root, path));
  let stage: (typeof STAGES)[number];
  try {
    const read = (JSON.parse(readFileSync(join(root, 'eval/stage.json'), 'utf8')) as { stage: unknown }).stage;
    const known = STAGES.find((s) => s === read);
    if (!known) return fail('eval/stage.json has no known stage');
    stage = known;
  } catch {
    return fail('eval/stage.json is missing or unreadable');
  }
  if (stage === 'setup' && has(runFile('dev'))) return fail('stage setup, but a dev extraction exists: move to dev');
  if (stage !== 'holdout' && has(runFile('holdout'))) return fail('a holdout extraction exists: the stage must be holdout');
  if (stage === 'setup') return { code: 0, lines: ['Stage setup: not scored.'], scores: [] };
  const sets: SetId[] = stage === 'holdout' ? ['dev', 'holdout'] : ['dev'];
  for (const id of sets) if (!has(runFile(id))) return fail(`stage ${stage} needs ${runFile(id)}`);
  if (stage === 'holdout') {
    if (!has(FREEZE_FILE)) return fail('stage holdout needs eval/freeze.json');
    const frozen = JSON.parse(readFileSync(join(root, FREEZE_FILE), 'utf8')) as Record<string, string>;
    const now = frozenHashes(root);
    if (!sameHashes(frozen, now)) return fail('frozen files changed');
  }
  try {
    const scores = sets.map((id) => scoreSet(id, root));
    return { code: scores.every((s) => s.pass) ? 0 : 1, lines: scores.flatMap(describe), scores };
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'scoring failed');
  }
}

function describe(s: Score): string[] {
  const pesos = (centavos: number) => `PHP ${(centavos / 100).toFixed(2)}`;
  return [
    `${s.setId}: ${s.pass ? 'PASS' : 'FAIL'}`,
    `  found ${s.found}/${s.leaks}, missed ${s.missed.length}, false alarms ${s.falseAlarms.length}, could not check ${s.unchecked}`,
    `  amount error on found leaks ${(s.amountError * 100).toFixed(2)}% (${pesos(s.amountErrorCentavos)} of ${pesos(s.plantedCentavos)} planted), missed amount ${pesos(s.missedCentavos)}`,
    `  facts accepted ${s.factsAccepted}, rejected ${s.factsRejected}`,
    ...(s.setId === 'dev' ? [...s.missed.map((m) => `  missed: ${m}`), ...s.falseAlarms.map((m) => `  false alarm: ${m}`)] : []),
  ];
}
