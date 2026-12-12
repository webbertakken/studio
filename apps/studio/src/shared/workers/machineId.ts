/**
 * The machine id a worker reports (docs/specs/015-studio/worker-pool.md#machine-id): exactly 32
 * lowercase hex characters. Anything else reads as unknown.
 */

const MACHINE_ID_PATTERN = /^[0-9a-f]{32}$/

export const MachineId = {
  /** The machine id in `value`, or `undefined` when it is missing or not well formed. */
  parse: (value: unknown): string | undefined =>
    typeof value === 'string' && MACHINE_ID_PATTERN.test(value) ? value : undefined,
} as const
