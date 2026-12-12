/**
 * Text values where an empty string means "no value": a blank form field, an unset header, a name
 * a player cleared. `Text.nonEmpty(value) ?? fallback` says so explicitly, where `value || fallback`
 * silently treated `''` as missing (dialect gate `empty-string-fallback`).
 */
export const Text = {
  /** The text, or `undefined` when it is empty, `null` or absent. */
  nonEmpty: (value: string | null | undefined): string | undefined =>
    value === null || value === undefined || value === '' ? undefined : value,
} as const
