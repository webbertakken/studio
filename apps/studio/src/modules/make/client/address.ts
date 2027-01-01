// Make's address (information-architecture.md, Make): the mode, and what is open in it. Without `v` and `run` nothing
// is selected, and the page starts something new.
import { z } from 'zod'
import type { LibraryItem } from '../../../shared/library'

export const makeSearch = z.object({
  /** The picture in focus: what stands on the stage, or what a drawing or a 3D model starts from. */
  v: z.string().max(64).optional(),
  /** The drawing or the 3D model on the stage. */
  run: z.string().max(64).optional(),
  mode: z.string().max(16).optional(),
  /** A work whose words start a new picture. */
  like: z.string().max(120).optional(),
})

export type MakeSearch = z.infer<typeof makeSearch>

/** Where Make opens an asset its maker made there; null for one that was made elsewhere. */
export const makeSearchOf = ({ id }: Pick<LibraryItem, 'id'>): MakeSearch | null => {
  const dot = id.indexOf('.')
  const record = id.slice(dot + 1)
  switch (id.slice(0, dot)) {
    case 'picture':
      return { v: record }
    case 'drawing':
      return { mode: 'svg', run: record }
    case 'model':
      return { mode: '3d', run: record }
    case 'sound':
      return { mode: 'sound' }
    case 'song':
      return { mode: 'music' }
    default:
      return null
  }
}
