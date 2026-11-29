import { expect, test } from 'vitest';
import { priceForMinutes, type Centavos } from '@/engine/money';

test.each([[150000, 60, 150000], [100, 15, 25], [101, 30, 51], [1, 29, 0], [1, 30, 1]])(
  'prices %i centavos per hour for %i minutes',
  (rate, minutes, expected) => expect(priceForMinutes(rate as Centavos, minutes)).toBe(expected),
);
