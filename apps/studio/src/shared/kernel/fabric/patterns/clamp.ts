/**
 * The value held inside `low`..`high`: below `low` it is `low`, above `high` it is `high`.
 * When the bounds cross (`low > high`, a box wider than its room), `high` wins; a caller that
 * pins to the start instead passes `Math.max(low, high)` as `high`.
 */
export const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), high)
