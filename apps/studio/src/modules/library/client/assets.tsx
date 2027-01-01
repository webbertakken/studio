// How the Library and Explore show an asset (information-architecture.md, Library): its name, its maker, the mark of
// its kind and its face.
import { AudioLines, Box, Music } from 'lucide-react'
import type { LibraryItem, LibraryKind } from '../../../shared/library'
import { projectName } from '../../../shared/projectNames'
import { type SmallPictures, smallPictures } from './smallPictures'

/** An asset's name when it has no words of its own. */
const KIND_NAMES: Record<LibraryKind, string> = {
  picture: 'Picture',
  drawing: 'Drawing',
  model: '3D model',
  song: 'Song',
  sound: 'Sound',
}

/** The mark a tile carries for an asset that is not a picture. */
const KIND_MARKS: Record<LibraryKind, string | null> = {
  picture: null,
  drawing: 'SVG',
  model: '3D',
  song: 'Song',
  sound: 'Sound',
}

/** Every word it goes by: its title or prompt, else what it is. */
export const wordsOf = (item: LibraryItem): string => item.title?.trim() || KIND_NAMES[item.kind]

const LONGEST_TITLE = 60

/** The first clause of a prompt, which can run for a page. */
export const clauseOf = (words: string): string => {
  const clause = words.split(/[,:;\n]|\.\s/, 1)[0]?.trim() || words
  return clause.length > LONGEST_TITLE
    ? `${clause.slice(0, LONGEST_TITLE).replace(/\s+\S*$/, '')}…`
    : clause
}

/** What an asset is called. */
export const titleOf = (item: LibraryItem): string => clauseOf(wordsOf(item))

/** Who made it (`me` reads You), else where it was made. */
export const madeByOf = (item: LibraryItem, me?: string): string => {
  if (!item.maker) return projectName(item.project)
  return item.maker.id === me ? 'You' : item.maker.name
}

export const isHeard = (item: LibraryItem): boolean => item.kind === 'song' || item.kind === 'sound'

/** The picture that shows an asset, small: a picture without a small version shows whole, and gives one. */
export const FacePicture = ({
  item,
  face,
  width,
  height,
  small = smallPictures,
}: {
  item: Pick<LibraryItem, 'id' | 'kind' | 'wantsPoster'>
  face: string
  width: number
  height: number
  /** Where small versions are made; a test hands its own. */
  small?: SmallPictures<HTMLImageElement>
}) => (
  <img
    src={face}
    alt=""
    loading="lazy"
    width={width}
    height={height}
    onLoad={
      item.kind === 'picture' && item.wantsPoster
        ? ({ currentTarget }) => void small.offer(item.id, currentTarget)
        : undefined
    }
  />
)

/** An asset's face: the picture that shows it, else a quiet glyph of its kind. */
export const Face = ({ item }: { item: LibraryItem }) => {
  if (item.face)
    return (
      <FacePicture
        item={item}
        face={item.face}
        width={item.width ?? 512}
        height={item.height ?? 512}
      />
    )
  const Glyph = item.kind === 'sound' ? AudioLines : item.kind === 'song' ? Music : Box
  return (
    <span className="tile-glyph">
      <Glyph aria-hidden="true" />
    </span>
  )
}

export const KindMark = ({ kind }: { kind: LibraryKind }) =>
  KIND_MARKS[kind] ? <span className="tile-mark type-label">{KIND_MARKS[kind]}</span> : null
