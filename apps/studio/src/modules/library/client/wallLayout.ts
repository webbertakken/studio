// The wall's layout (information-architecture.md, Explore): columns of equal width, each work at its own proportions in
// the column that is shortest so far. Places come from known sizes, so nothing moves when a picture loads, and from
// the order alone, so nothing shown moves when more works join. Pure: the page draws what it says.

export type WallTile = {
  /** Width over height of what the tile shows. */
  readonly ratio: number
  /** A burst: the works under the top one rise above it. */
  readonly stacked: boolean
}

export type WallRoom = {
  readonly width: number
  /** Height of the words under each tile, where they stand under it (touch). */
  readonly caption: number
}

export type WallPlace = {
  readonly left: number
  readonly top: number
  readonly width: number
  /** The height of the art, without its stack's rise and its words. */
  readonly art: number
}

const NARROWEST_COLUMN = 220
const GAP = 16
const GAP_NARROW = 10
/** Below this width the gaps are narrow (a phone). */
const NARROW_ROOM = 560
export const STACK_RISE = 10

const WIDEST_RATIO = 1.8
const TALLEST_RATIO = 0.6

/** A face's proportions, kept from a sliver or a banner; square when its size is unknown. */
export const ratioOf = (face: {
  readonly width: number | null
  readonly height: number | null
}): number =>
  face.width && face.height
    ? Math.min(WIDEST_RATIO, Math.max(TALLEST_RATIO, face.width / face.height))
    : 1

export const wallOf = (
  tiles: ReadonlyArray<WallTile>,
  room: WallRoom,
): { readonly places: ReadonlyArray<WallPlace>; readonly height: number } => {
  const gap = room.width < NARROW_ROOM ? GAP_NARROW : GAP
  const columns = Math.max(2, Math.floor((room.width + gap) / (NARROWEST_COLUMN + gap)))
  const width = Math.max(0, (room.width - gap * (columns - 1)) / columns)
  const bottoms = Array.from({ length: columns }, () => 0)
  const places = tiles.map((tile): WallPlace => {
    const top = Math.min(...bottoms)
    const column = bottoms.indexOf(top)
    const art = Math.round(width / tile.ratio)
    bottoms[column] = top + (tile.stacked ? STACK_RISE : 0) + art + room.caption + gap
    return { left: column * (width + gap), top, width, art }
  })
  return { places, height: Math.max(0, Math.max(...bottoms) - gap) }
}
