import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}, 'not a real date');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const monthStart = isoDate.refine((s) => s.endsWith('-01'), 'must be the first of a month');
const clientId = z.string().regex(/^[A-Z]{3}$/);
const chargeCode = z.string().regex(/^[A-Z][A-Z0-9_]*$/);
const jobCode = z.string().regex(/^X-[A-Z]{3}-\d{2}$/);
const money = z.number().nonnegative();
const evidence = z.array(z.object({ file: z.string().min(1), quote: z.string().min(1) })).min(1);
const base = { id: z.string().min(1), clientId, evidence };

export const setSchema = z.object({
  setId: z.enum(['dev', 'holdout']),
  agency: z.string().min(1),
  demoData: z.literal(true),
  quarterStart: isoDate,
  quarterEnd: isoDate,
  invoicesThrough: isoDate,
});
export const clientsSchema = z.array(z.object({ clientId, name: z.string().min(1) })).min(1);

export const factSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('rate'), chargeCode, amount: money, effectiveFrom: monthStart }),
  z.object({
    ...base,
    type: z.literal('retainer'),
    monthlyFee: money,
    includedHours: z.number().positive(),
    rollover: z.enum(['none', 'next_month']),
    overageRate: money,
    effectiveFrom: monthStart,
  }),
  z.object({
    ...base,
    type: z.literal('increase'),
    chargeCode,
    newAmount: money.nullish(),
    percent: z.number().positive().nullish(),
    effectiveFrom: monthStart,
    conditional: z.boolean(),
  }).refine((f) => (f.newAmount == null) !== (f.percent == null), 'give newAmount or percent'),
  z.object({ ...base, type: z.literal('notice'), chargeCode, effectiveFrom: monthStart }),
  z.object({ ...base, type: z.literal('cap'), chargeCode, maxHours: z.number().positive() }),
  z.object({
    ...base,
    type: z.literal('extra'),
    jobCode,
    amount: money.nullish(),
    date: isoDate,
    status: z.enum(['approved', 'declined', 'cancelled', 'included']),
  }).refine((f) => f.status !== 'approved' || f.amount != null, 'an approved extra needs an amount'),
  z.object({
    ...base,
    type: z.literal('waiver'),
    target: z.enum(['increase', 'charge', 'job']),
    chargeCode: chargeCode.nullish(),
    jobCode: jobCode.nullish(),
    fromMonth: month,
    toMonth: month,
  })
    .refine((f) => (f.target === 'job' ? f.jobCode != null : f.chargeCode != null), 'target code missing')
    .refine((f) => f.fromMonth <= f.toMonth, 'months reversed'),
]);
export type Fact = z.infer<typeof factSchema>;
export type FactOf<T extends Fact['type']> = Extract<Fact, { type: T }>;

const optional = <T extends z.ZodType>(schema: T) => z.union([z.literal(''), schema]);

export const timeRowSchema = z.object({
  entryId: z.string().min(1),
  clientId,
  date: isoDate,
  person: z.string().min(1),
  chargeCode: optional(chargeCode),
  jobCode: optional(jobCode),
  minutes: z.number().int().positive().multipleOf(15),
  billable: z.enum(['yes', 'no']),
  description: z.string(),
}).refine((r) => (r.chargeCode === '') !== (r.jobCode === ''), 'needs a charge code or a job code, not both');

export const invoiceRowSchema = z.object({
  lineId: z.string().min(1),
  invoiceNo: z.string().min(1),
  clientId,
  invoiceDate: isoDate,
  serviceMonth: month,
  kind: z.enum(['hours', 'retainer', 'overage', 'extra', 'credit']),
  chargeCode: optional(chargeCode),
  jobCode: optional(jobCode),
  description: z.string(),
  quantityMinutes: z.number().int().positive(),
  unitPrice: z.number().int(),
  amount: z.number().int(),
  creditsLineId: z.string(),
});

export type TimeRow = z.infer<typeof timeRowSchema>;
export type InvoiceRow = z.infer<typeof invoiceRowSchema>;
export type SetInfo = z.infer<typeof setSchema>;
export type Client = z.infer<typeof clientsSchema>[number];
export type Dataset = {
  set: SetInfo;
  clients: Client[];
  docs: Record<string, string>;
  time: TimeRow[];
  invoices: InvoiceRow[];
};
