// The studio's files in the minis studio's buckets, and what copying them into `studio-assets` takes
// (scope.md, Migration from minis studio). Playground, ad hoc and verification jobs' files and every Brainstorming
// picture move; the games' files stay with the minis app. A copy only adds: it never deletes or overwrites a
// destination object that already holds the source's bytes.

/** A bucket the studio's files are copied from, and which of its prefixes are the studio's. */
export type AssetSource = {
  /** How the copier names the bucket it is bound to. */
  readonly id: 'assets' | 'brainstorm'
  readonly bucket: string
  /** The bucket's jurisdiction (`eu`), when it has one. */
  readonly jurisdiction?: string
  readonly prefixes: ReadonlyArray<string>
}

export const ASSET_SOURCES: ReadonlyArray<AssetSource> = [
  {
    id: 'assets',
    bucket: 'minigames-studio-assets-production',
    jurisdiction: 'eu',
    prefixes: ['__prototype__/', 'adhoc/', '_verification/'],
  },
  { id: 'brainstorm', bucket: 'minis-studio-brainstorm', prefixes: [''] },
]

export const ASSET_DESTINATION = 'studio-assets'

/** An object as a bucket listing names it: its etag is the MD5 of a single-part upload. */
export type ListedObject = {
  readonly key: string
  readonly etag: string
  readonly size: number
  readonly contentType: string | null
}

export type CopyPlan = {
  /** Objects the destination lacks, or holds with other bytes. */
  readonly copy: ReadonlyArray<ListedObject>
  /** Objects the destination already holds with the same bytes. */
  readonly same: number
}

/** A multipart upload's etag is no MD5 (`<hash>-<parts>`); only bytes can tell such an object apart. */
const isPlainMd5 = (etag: string): boolean => /^[0-9a-f]{32}$/.test(etag)

/** What to copy: every source object the destination does not hold with the same MD5. */
export const planCopy = (
  source: ReadonlyArray<ListedObject>,
  destination: ReadonlyArray<ListedObject>,
): CopyPlan => {
  const held = new Map(destination.map((object) => [object.key, object]))
  const copy = source.filter((object) => {
    const there = held.get(object.key)
    return !there || !isPlainMd5(object.etag) || there.etag !== object.etag
  })
  return { copy, same: source.length - copy.length }
}
