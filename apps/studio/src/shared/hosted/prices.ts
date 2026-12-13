/**
 * Listed prices of the hosted routes (docs/specs/015-studio/hosted-models.md, "Costing"): US
 * dollars per call, read on 7 October 2026 (BFL from docs.bfl.ml/quick_start/pricing, Replicate
 * from each model page), the benchmark catalogue's prices. A call's estimate is the price listed on
 * the day it is sent; the provider settles the cost. This table is the one place a price changes.
 */

import type { BenchMode } from '../types/bench'
import { microUsdOf } from './providers'

type DatedPrice = {
  readonly usd: number
  /** The price applies from this moment (inclusive); absent means since the route existed. */
  readonly from?: string
}

type RoutePrice = {
  readonly modes: ReadonlyArray<BenchMode>
  /** Oldest first. */
  readonly prices: ReadonlyArray<DatedPrice>
}

const ALL: BenchMode[] = ['removal', 'edit', 'generate']
const DIFFERENCES: BenchMode[] = ['removal', 'edit']

/** FLUX 3 Image's launch price ends on 8 October 2026 at 15:00 UTC. */
export const FLUX_3_PRICE_CHANGE = '2026-10-08T15:00:00.000Z'

const HOSTED_PRICES: Readonly<Record<string, ReadonlyArray<RoutePrice>>> = {
  'flux-3': [{ modes: ALL, prices: [{ usd: 0.024 }, { usd: 0.048, from: FLUX_3_PRICE_CHANGE }] }],
  'flux2-klein-9b': [{ modes: ALL, prices: [{ usd: 0.017 }] }],
  'flux2-klein-4b-api': [{ modes: ALL, prices: [{ usd: 0.015 }] }],
  'flux-kontext-pro': [{ modes: ALL, prices: [{ usd: 0.04 }] }],
  'flux-fill-pro': [{ modes: DIFFERENCES, prices: [{ usd: 0.05 }] }],
  'flux-erase': [{ modes: ['removal'], prices: [{ usd: 0.034 }] }],
  'gemini-nano-banana-2-1': [{ modes: ALL, prices: [{ usd: 0.0336 }] }],
  'gemini-nano-banana-3': [{ modes: ALL, prices: [{ usd: 0.0336 }] }],
  'qwen-image-edit-2511-replicate': [{ modes: DIFFERENCES, prices: [{ usd: 0.03 }] }],
  'gpt-image-2-5-flare': [{ modes: ['removal', 'generate'], prices: [{ usd: 0.012 }] }],
}

/** The listed price of one call, in dollars, at a moment; throws for an unpriced route and mode. */
export const listedPriceUsd = (modelId: string, mode: BenchMode, at: string): number => {
  const rows = Object.hasOwn(HOSTED_PRICES, modelId) ? (HOSTED_PRICES[modelId] ?? []) : []
  const row = rows.find((candidate) => candidate.modes.includes(mode))
  const moment = Date.parse(at)
  const current = row?.prices
    .filter((price) => price.from === undefined || Date.parse(price.from) <= moment)
    .at(-1)
  if (!current) throw new Error(`no listed price for ${modelId} ${mode}`)
  return current.usd
}

/** The listed price in whole micro-dollars. */
export const listedPriceMicroUsd = (modelId: string, mode: BenchMode, at: string): number =>
  microUsdOf(listedPriceUsd(modelId, mode, at))
