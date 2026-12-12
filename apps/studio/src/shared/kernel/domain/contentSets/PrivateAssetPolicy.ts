/**
 * Which stored assets of a game players may never fetch
 * (docs/specs/015-studio/content-sets.md#private-and-public-assets). A content set's sources may give
 * its answer away; a game declares the asset types under its key prefix (`<prefix>/<type>/…`) that the
 * public download routes serve, and every other type of the game is private.
 */

export type PrivateAssetPolicy = {
  /** The first segment of every key the policy governs, such as `findTheDifferences`. */
  readonly keyPrefix: string
  /** Asset types starting with one of these are public; an empty list keeps the prefix private. */
  readonly publicTypePrefixes: ReadonlyArray<string>
}

const segments = (key: string): readonly [string, string | undefined] => {
  const [prefix = '', type] = key.split('/')
  return [prefix, type]
}

export const PrivateAssetPolicy = {
  /** True for a key under the policy's prefix that names a type. */
  governs: (policy: PrivateAssetPolicy, key: string): boolean => {
    const [prefix, type] = segments(key)
    return prefix === policy.keyPrefix && type !== undefined
  },

  /** True when the public routes must refuse `key`: under the prefix and of no public type. */
  isPrivate: (policy: PrivateAssetPolicy, key: string): boolean => {
    const [prefix, type = ''] = segments(key)
    if (prefix !== policy.keyPrefix) return false
    return !policy.publicTypePrefixes.some((publicType) => type.startsWith(publicType))
  },

  /** `isPrivate` over every policy. */
  isPrivateIn: (policies: ReadonlyArray<PrivateAssetPolicy>, key: string): boolean =>
    policies.some((policy) => PrivateAssetPolicy.isPrivate(policy, key)),

  /** True when some policy governs `key`: its game's authenticated source route may read it. */
  governedByAny: (policies: ReadonlyArray<PrivateAssetPolicy>, key: string): boolean =>
    policies.some((policy) => PrivateAssetPolicy.governs(policy, key)),
} as const
