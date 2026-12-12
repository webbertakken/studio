/**
 * A generated picture's sizes (agent-access.md, `playground generate`): 4:3 by default, as the
 * benchmark generates (hosted-models.md, "Requests"); square for a square picture;
 * small square for a picture designed for a small grid (512 is Qwen-Image-2512's smallest clean
 * size). Hosted models render 4:3 only.
 */

import { memberOf } from '../kernel'
export const GENERATE_SIZES = {
  landscape: { width: 1184, height: 880 },
  square: { width: 1024, height: 1024 },
  'small-square': { width: 512, height: 512 },
} as const

export type GenerateSize = keyof typeof GENERATE_SIZES

const isSizeName = (key: string): key is GenerateSize => Object.hasOwn(GENERATE_SIZES, key)

const SIZE_NAMES: ReadonlyArray<GenerateSize> = Object.keys(GENERATE_SIZES).filter(isSizeName)

export const GenerateSizes = {
  /** The size a request names, or null for one the studio does not know. */
  of: (value: unknown): GenerateSize | null => memberOf(SIZE_NAMES, value),

  /** Every size's name, for a refusal: "landscape, square or small-square". */
  names: (): string => `${SIZE_NAMES.slice(0, -1).join(', ')} or ${SIZE_NAMES.at(-1)}`,
} as const
