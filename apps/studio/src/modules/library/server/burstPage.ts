// A page of bursts (information-architecture.md, Explore): works are read until enough stacks stand on the wall, so a
// run of hundreds is one tile and the page still fills.
import type { LibraryItem } from '../../../shared/library'
import { Bursts, type LibraryBurst } from '../../../shared/libraryBursts'
import type { Cursor, IndexedItem, LibraryIndex, LibraryQuery } from './libraryIndex'

const WORKS_PER_READ = 100
/** A page stops after this many reads, however few stacks it found; the next page goes on from there. */
const MOST_READS = 6

/** Up to `query.limit` bursts from where the page starts; a burst the page ends in goes on in the next one. */
export const readBursts = async (
  index: Pick<LibraryIndex, 'page'>,
  query: LibraryQuery,
  answer: (found: IndexedItem) => LibraryItem,
): Promise<{ bursts: ReadonlyArray<LibraryBurst>; next: Cursor | null }> => {
  const works: LibraryItem[] = []
  let after = query.after
  let bursts: ReadonlyArray<LibraryBurst> = []
  for (let reads = 0; reads < MOST_READS; reads += 1) {
    const page = await index.page({ ...query, after, limit: WORKS_PER_READ })
    works.push(...page.items.map(answer))
    after = page.next
    bursts = Bursts.of(works)
    if (after === null || bursts.length > query.limit) break
  }
  const overflow = bursts[query.limit]
  if (!overflow) return { bursts, next: after }
  // The page ends just before the first burst it has no room for.
  const shown = works.slice(
    0,
    works.findIndex((work) => work.id === overflow.lead.id),
  )
  const last = shown.at(-1)
  return {
    bursts: Bursts.of(shown),
    next: last ? { madeAt: last.madeAt, id: last.id } : null,
  }
}
