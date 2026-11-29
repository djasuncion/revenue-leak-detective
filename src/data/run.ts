import { z } from 'zod';
import { checkFacts, type Checked } from '../engine/quote-check.ts';
import { factSchema, type Dataset, type Fact } from './schemas.ts';

export const runSchema = z.object({
  setId: z.enum(['dev', 'holdout']),
  date: z.string(),
  cliVersion: z.string(),
  model: z.string(),
  promptHash: z.string(),
  inputHashes: z.record(z.string(), z.string()),
  calls: z.array(z.object({ clientId: z.string(), facts: z.array(z.unknown()) })),
});
export type Run = z.infer<typeof runSchema>;
export type RejectedFact = { id: string; clientId: string; type: string; quote: string; reason: string };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export function readFacts(run: Run, data: Dataset): { accepted: Checked[]; rejected: RejectedFact[] } {
  const valid: Fact[] = [];
  const rejected: RejectedFact[] = [];
  run.calls.forEach(({ clientId, facts }) => facts.forEach((raw, i) => {
    const fact = (raw ?? {}) as Record<string, unknown>;
    const id = `${clientId}-${i + 1}`;
    const parsed = factSchema.safeParse({ ...fact, id, clientId });
    if (parsed.success && (fact.clientId === undefined || fact.clientId === clientId)) {
      valid.push(parsed.data);
      return;
    }
    const first = Array.isArray(fact.evidence) ? (fact.evidence[0] as Record<string, unknown> | undefined) : undefined;
    rejected.push({
      id, clientId, type: text(fact.type) || 'unknown', quote: text(first?.quote),
      reason: parsed.success ? 'names another client' : 'does not match the fact format',
    });
  }));
  const checked = checkFacts(valid, data.docs);
  checked.rejected.forEach(({ fact, reason }) => rejected.push({
    id: fact.id, clientId: fact.clientId, type: fact.type, quote: fact.evidence[0]!.quote, reason,
  }));
  return { accepted: checked.accepted, rejected };
}
