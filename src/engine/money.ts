export type Centavos = number & { readonly __unit: 'centavos' };

export function priceForMinutes(rate: Centavos, minutes: number): Centavos {
  return Math.floor((rate * minutes + 30) / 60) as Centavos;
}
