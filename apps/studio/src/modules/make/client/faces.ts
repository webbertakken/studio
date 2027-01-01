// The small versions of the maker's pictures (information-architecture.md, Library), by picture: what a card shows of a
// picture, which itself is large.
import type { LibraryItem } from '../../../shared/library'

type Small = Pick<LibraryItem, 'id' | 'face' | 'wantsPoster'>

export type Faces = ReadonlyMap<string, Small>

const PICTURE = 'picture.'

export const Faces = {
  none: new Map() as Faces,
  of: (items: ReadonlyArray<Small>): Faces =>
    new Map(
      items
        .filter((item) => item.id.startsWith(PICTURE))
        .map((item) => [item.id.slice(PICTURE.length), item]),
    ),
} as const
