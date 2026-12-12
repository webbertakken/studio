/**
 * Whether `value` is one of a closed list of literals (a `const` array of stages, kinds, windows).
 * `Array.prototype.includes` takes only the list's own element type, so asking it about an unknown
 * value needs a cast first; this compares each member instead and narrows on a match.
 */
export function isOneOf<const T>(values: ReadonlyArray<T>, value: unknown): value is T {
  return values.some((candidate) => candidate === value)
}

/**
 * The member of a closed list that `value` names, typed as the list's member type, or null when it
 * names none: a stored column, a query parameter or a select's value read back as a known literal.
 * A caller with a default writes `memberOf(values, value) ?? fallback`.
 */
export function memberOf<const T>(values: ReadonlyArray<T>, value: unknown): T | null {
  return isOneOf(values, value) ? value : null
}
