import { isOneOf } from '../kernel'

/**
 * The hosted providers the studio Worker calls (docs/specs/015-studio/hosted-models.md): Black
 * Forest Labs and Replicate, and the money rules every call and cap shares. Pure.
 */

export const HOSTED_PROVIDERS = ['bfl', 'replicate'] as const
export type HostedProvider = (typeof HOSTED_PROVIDERS)[number]

export const HOSTED_PROVIDER_LABELS: Readonly<Record<HostedProvider, string>> = {
  bfl: 'Black Forest Labs',
  replicate: 'Replicate',
}

export const isHostedProvider = (value: unknown): value is HostedProvider =>
  isOneOf(HOSTED_PROVIDERS, value)

/** The director's exchange rate for caps, the benchmark's: 1 USD = 0.92 EUR. */
export const EUR_PER_USD = 0.92

/** Micro-dollars in a dollar: call money is stored as whole micro-dollars ($0.024 = 24 000). */
const MICRO_USD_PER_USD = 1_000_000

/** Webber's starting monthly caps, in euro cents: €10 for BFL, €5 for Replicate. */
export const HOSTED_DEFAULT_CAP_CENTS: Readonly<Record<HostedProvider, number>> = {
  bfl: 1000,
  replicate: 500,
}

/** The highest cap an admin may set: €1,000 a month. */
const HOSTED_CAP_MAX_CENTS = 100_000

/** Whole micro-dollars of a dollar amount. */
export const microUsdOf = (usd: number): number => Math.round(usd * MICRO_USD_PER_USD)

/** Dollars of whole micro-dollars. */
export const usdOfMicro = (microUsd: number): number => microUsd / MICRO_USD_PER_USD

/** Euros of whole micro-dollars, at the director's rate. */
export const eurOfMicroUsd = (microUsd: number): number =>
  (microUsd / MICRO_USD_PER_USD) * EUR_PER_USD

/** Whether a spend plus a new estimate stays within a cap (the rule the reserve statement keeps). */
export const fitsCap = (
  spentMicroUsd: number,
  estimateMicroUsd: number,
  capCents: number,
): boolean => (spentMicroUsd + estimateMicroUsd) * EUR_PER_USD <= capCents * 10_000

export type CapParse =
  | { readonly ok: true; readonly capCents: number }
  | { readonly ok: false; readonly error: string }

/** An admin's cap in euros: finite, 0 to €1,000, at most two decimals. */
export const parseCapEur = (value: unknown): CapParse => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, error: 'capEur must be a number of euros' }
  }
  const cents = Math.round(value * 100)
  if (Math.abs(cents - value * 100) > 1e-6) {
    return { ok: false, error: 'capEur takes at most two decimals' }
  }
  if (cents < 0 || cents > HOSTED_CAP_MAX_CENTS) {
    return { ok: false, error: `capEur must be from 0 to ${HOSTED_CAP_MAX_CENTS / 100}` }
  }
  return { ok: true, capCents: cents }
}

/** The spend bucket of a moment: its calendar month in UTC, `YYYY-MM`. */
export const monthOf = (iso: string): string => new Date(iso).toISOString().slice(0, 7)
