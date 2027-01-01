// Pick up again (information-architecture.md, Make: nothing open): the maker's newest works of every kind, a picture
// with its versions once and a run of the same song once, each with the address that opens it.
import { instantOf } from '../../../client/time'
import type { LibraryItem, LibraryKind } from '../../../shared/library'
import type { LibraryBurst } from '../../../shared/libraryBursts'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { clauseOf, titleOf as assetTitleOf } from '../../library/client/assets'
import { type MakeSearch, makeSearchOf } from './address'
import { faceOf, titleOf, type Work, worksOf } from './thread'

export type PickUp = {
  readonly id: string
  readonly title: string
  /** "5 versions", "3 takes", "Making version 2"; none for a single work that is done. */
  readonly detail: string | null
  readonly at: string
  readonly opens: MakeSearch
} & (
  | { readonly kind: 'picture'; readonly picture: PlaygroundImage | undefined }
  | { readonly kind: Exclude<LibraryKind, 'picture'>; readonly item: LibraryItem }
)

const detailOf = ({ versions }: Work): string | null => {
  const last = versions.at(-1)
  if (last && last.status !== 'done' && last.status !== 'failed')
    return versions.length > 1 ? `Making version ${versions.length}` : 'Making it'
  return versions.length > 1 ? `${versions.length} versions` : null
}

/** A work that never landed and is not on its way is no work to go on with: Needs you says why it failed. */
const ofWork = (work: Work): ReadonlyArray<PickUp> => {
  const last = work.versions.at(-1)
  const picture = faceOf(work)
  if (!last || (!picture && last.status === 'failed')) return []
  return [
    {
      id: work.rootId,
      kind: 'picture',
      title: clauseOf(titleOf(work)),
      detail: detailOf(work),
      at: last.createdAt,
      opens: { v: last.status === 'failed' && picture ? picture.id : last.id },
      picture,
    },
  ]
}

const ofBurst = ({ lead, members }: LibraryBurst): ReadonlyArray<PickUp> => {
  const opens = makeSearchOf(lead)
  // The thread holds the pictures, with their versions and those still being made.
  if (lead.kind === 'picture' || opens === null) return []
  return [
    {
      id: lead.id,
      kind: lead.kind,
      title: assetTitleOf(lead),
      detail: members.length > 1 ? `${members.length} takes` : null,
      at: lead.madeAt,
      opens,
      item: lead,
    },
  ]
}

/** The newest `most` works of `images` and `bursts` together, newest first. */
export const pickUpsOf = (
  images: ReadonlyArray<PlaygroundImage>,
  bursts: ReadonlyArray<LibraryBurst>,
  most: number,
): ReadonlyArray<PickUp> =>
  [...worksOf(images).flatMap(ofWork), ...bursts.flatMap(ofBurst)]
    .toSorted((left, right) => instantOf(right.at).getTime() - instantOf(left.at).getTime())
    .slice(0, most)
