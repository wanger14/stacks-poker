/**
 * Money utilities. RULE: all money is an integer number of cents plus an ISO
 * currency code. Never use floats for money. JS numbers hold integers exactly
 * up to 2^53 (~90 trillion dollars), which is plenty; the database uses BIGINT.
 */

export type Cents = number;

export type CurrencyCode = "CAD" | "USD" | (string & {});

export interface Money {
  readonly cents: Cents;
  readonly currency: CurrencyCode;
}

export class MoneyError extends Error {
  override name = "MoneyError";
}

export function assertCents(value: number, label = "amount"): asserts value is Cents {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} must be a whole number of cents, got ${value}`);
  }
}

export function money(cents: Cents, currency: CurrencyCode): Money {
  assertCents(cents);
  if (!/^[A-Z]{3}$/.test(currency)) throw new MoneyError(`Invalid currency code: ${currency}`);
  return { cents, currency };
}

/** Parse a user-typed amount like "20", "12.5", "$1,250.75", "-3.10" into cents. */
export function parseMoney(input: string): Cents {
  const cleaned = input.trim().replace(/[$,\s]/g, "");
  const match = /^(-)?(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match) throw new MoneyError(`Not a valid amount: "${input}"`);
  const [, sign, whole, frac = ""] = match;
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  assertCents(cents);
  return sign ? -cents : cents;
}

/** Format cents for display, e.g. 125075 -> "$1,250.75". */
export function formatMoney(cents: Cents, currency: CurrencyCode = "CAD", locale = "en-CA"): string {
  assertCents(cents);
  // Integer division keeps formatting exact; Intl only sees a 2-decimal value.
  return new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(
    cents / 100,
  );
}

/** Like formatMoney but always shows a sign: "+$20.00", "-$5.50", "$0.00". */
export function formatSigned(cents: Cents, currency: CurrencyCode = "CAD", locale = "en-CA"): string {
  if (cents === 0) return formatMoney(0, currency, locale);
  return (cents > 0 ? "+" : "-") + formatMoney(Math.abs(cents), currency, locale);
}

export function sumCents(values: readonly Cents[]): Cents {
  let total = 0;
  for (const v of values) {
    assertCents(v);
    total += v;
  }
  assertCents(total, "total");
  return total;
}

export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency([a, b]);
  return money(a.cents + b.cents, a.currency);
}

export function assertSameCurrency(values: readonly Money[]): CurrencyCode | undefined {
  const first = values[0]?.currency;
  for (const v of values) {
    if (v.currency !== first) throw new MoneyError(`Cannot mix currencies (${first} and ${v.currency}) in one game`);
  }
  return first;
}

/**
 * Split cents into `parts` integer shares that sum exactly to the total.
 * The leftover cents go to the first shares (e.g. 100 / 3 -> [34, 33, 33]).
 */
export function splitEvenly(total: Cents, parts: number): Cents[] {
  assertCents(total);
  if (!Number.isInteger(parts) || parts <= 0) throw new MoneyError("parts must be a positive integer");
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / parts);
  const remainder = abs % parts;
  return Array.from({ length: parts }, (_, i) => sign * (base + (i < remainder ? 1 : 0)) || 0);
}

/** Convert chips to cents given a chip value in cents per chip (e.g. 1 chip = 25 cents). */
export function chipsToCents(chips: number, centsPerChip: Cents): Cents {
  if (!Number.isInteger(chips) || chips < 0) throw new MoneyError("chip count must be a non-negative integer");
  assertCents(centsPerChip, "centsPerChip");
  const cents = chips * centsPerChip;
  assertCents(cents);
  return cents;
}
