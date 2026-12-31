// The one currency conversion path, shared by the app (src/lib/currency.ts re-exports it) and the
// server functions, so a price is never converted by two different sets of rates.
export type Currency = 'GBP' | 'USD' | 'EUR';

// Static reference rates relative to GBP (base). Approximate, updated 2025.
// Real-time FX would require an API call; these are good enough for indicative pricing.
export const RATES: Record<Currency, number> = {
  GBP: 1,
  USD: 1.27,
  EUR: 1.17,
};

export function isCurrency(value: string): value is Currency {
  return value === 'GBP' || value === 'USD' || value === 'EUR';
}

/** Convert from the original currency, never from a previously displayed amount. */
export function convertCurrency(amount: number, from: Currency, to: Currency): number {
  return +(amount / RATES[from] * RATES[to]).toFixed(2);
}
