import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

export type SetId = 'dev' | 'holdout';
export const setDir = (id: SetId) => (id === 'dev' ? 'data/dev' : 'eval/holdout');
export const runFile = (id: SetId) => (id === 'dev' ? 'data/runs/dev/extraction.json' : 'eval/runs/holdout/extraction.json');

/** Inputs only. Never opens expected.json. */
export function readInputs(id: SetId, root = '.'): Record<string, string> {
  const dir = join(root, setDir(id));
  const files: Record<string, string> = {};
  const add = (name: string) => {
    if (existsSync(join(dir, name))) files[name] = readFileSync(join(dir, name), 'utf8');
  };
  ['set.json', 'clients.json', 'timesheets.csv', 'invoices.csv'].forEach(add);
  for (const folder of ['contracts', 'chats']) {
    if (!existsSync(join(dir, folder))) continue;
    readdirSync(join(dir, folder)).sort().forEach((name) => add(`${folder}/${name}`));
  }
  return files;
}

export const KINDS = ['unbilled_hours', 'over_retainer', 'wrong_rate', 'missed_increase', 'unbilled_extra', 'duplicate_bill'] as const;
const kind = z.enum(KINDS);
export const expectedSchema = z.object({
  setId: z.enum(['dev', 'holdout']),
  leaks: z.array(z.object({
    id: z.string(), kind, direction: z.enum(['under', 'over']), key: z.string(),
    amountCentavos: z.number().int().positive(), why: z.string(),
  })),
  traps: z.array(z.object({ id: z.string(), key: z.string(), looksLike: kind, why: z.string() })),
});
export type Expected = z.infer<typeof expectedSchema>;

export function readExpected(id: SetId, root = '.'): Expected {
  try {
    return expectedSchema.parse(JSON.parse(readFileSync(join(root, setDir(id), 'expected.json'), 'utf8')));
  } catch {
    // Parser and schema messages can quote the answers, so they are not passed on.
    throw new Error(`${id} expected.json is missing or does not match the format`);
  }
}

/** Composition rules. Messages carry counts and rules only, never contents. */
export function expectedProblems(e: Expected, id: SetId, clientCount: number): string[] {
  const out: string[] = [];
  if (e.setId !== id) out.push('setId does not match');
  if (clientCount !== 5) out.push('needs 5 clients');
  if (e.leaks.length !== 15) out.push('needs 15 leaks');
  if (e.traps.length !== 10) out.push('needs 10 traps');
  for (const k of KINDS) if (e.leaks.filter((l) => l.kind === k).length < 2) out.push(`needs 2 or more ${k}`);
  for (const d of ['under', 'over'] as const) {
    if (!e.leaks.some((l) => l.kind === 'wrong_rate' && l.direction === d)) out.push(`needs a wrong_rate ${d}`);
  }
  if (new Set(e.leaks.map((l) => `${l.kind}|${l.key}`)).size !== e.leaks.length) out.push('leak key repeats');
  if (new Set([...e.leaks, ...e.traps].map((x) => x.id)).size !== e.leaks.length + e.traps.length) out.push('id repeats');
  return out;
}
