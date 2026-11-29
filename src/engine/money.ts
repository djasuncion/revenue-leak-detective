export type Centavos = number & { readonly __unit: 'centavos' };

export function toCentavos(pesos: number): Centavos {
  return Math.round(pesos * 100) as Centavos;
}

export function priceForMinutes(rate: Centavos, minutes: number): Centavos {
  return Math.floor((rate * minutes + 30) / 60) as Centavos;
}

export function applyPercent(amount: Centavos, percent: number): Centavos {
  const basisPoints = Math.round(percent * 100);
  return (amount + Math.floor((amount * basisPoints + 5000) / 10000)) as Centavos;
}

export function formatPesos(amount: Centavos): string {
  const abs = Math.abs(amount);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+$)/g, ',');
  return `${amount < 0 ? '-' : ''}PHP ${whole}.${String(abs % 100).padStart(2, '0')}`;
}
