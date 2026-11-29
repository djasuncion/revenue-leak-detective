import { expect, test } from 'vitest';
import { applyPercent, formatPesos, priceForMinutes, toCentavos, type Centavos } from '@/engine/money';

const c = (n: number) => n as Centavos;

test.each([[150000, 60, 150000], [100, 15, 25], [101, 30, 51], [1, 29, 0], [1, 30, 1]])(
  'prices %i centavos per hour for %i minutes',
  (rate, minutes, expected) => expect(priceForMinutes(c(rate), minutes)).toBe(expected),
);
test.each([[1000, 8, 1080], [105, 10, 116], [100, 7.5, 108]])('%i plus %d percent', (amount, percent, expected) =>
  expect(applyPercent(c(amount), percent)).toBe(expected));
test.each([[0, 'PHP 0.00'], [123456705, 'PHP 1,234,567.05'], [-5000, '-PHP 50.00']])('formats %i', (amount, text) =>
  expect(formatPesos(c(amount))).toBe(text));
test('reads pesos without float drift', () => expect(toCentavos(1200.5)).toBe(120050));
