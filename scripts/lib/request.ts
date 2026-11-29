import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { hashText } from './hash.ts';

const fact = z.object({
  type: z.enum(['rate', 'retainer', 'increase', 'notice', 'cap', 'extra', 'waiver']),
  chargeCode: z.string().nullable(), jobCode: z.string().nullable(),
  amount: z.number().nullable(), newAmount: z.number().nullable(), percent: z.number().nullable(),
  monthlyFee: z.number().nullable(), includedHours: z.number().nullable(), overageRate: z.number().nullable(),
  rollover: z.enum(['none', 'next_month']).nullable(), conditional: z.boolean().nullable(), maxHours: z.number().nullable(),
  status: z.enum(['approved', 'declined', 'cancelled', 'included']).nullable(),
  target: z.enum(['increase', 'charge', 'job']).nullable(),
  effectiveFrom: z.string().nullable(), date: z.string().nullable(),
  fromMonth: z.string().nullable(), toMonth: z.string().nullable(),
  evidence: z.array(z.object({ file: z.string(), quote: z.string() })),
});
const { $schema: _draft, ...jsonSchema } = z.toJSONSchema(z.object({ facts: z.array(fact) }), { target: 'draft-07' });
void _draft;

export const schemaText = JSON.stringify(jsonSchema);
export const readPrompt = (root = '.') => readFileSync(join(root, 'prompts/extract.md'), 'utf8').replace(/\r\n/g, '\n');
export const promptHash = (root = '.') => hashText(readPrompt(root) + schemaText);
