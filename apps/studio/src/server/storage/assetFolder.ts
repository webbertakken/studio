/**
 * Where an asset is kept (public-api.md, Asset files): `<project>/<kind>/<name>`, each part held to one shape, so no
 * part ever names another asset's folder.
 */
import { refuse } from '../errors'

const PARTS = {
  project: { shape: '[a-zA-Z0-9_-]{1,64}', words: '1 to 64 letters, digits, - or _' },
  kind: {
    shape: '[a-z][a-z0-9_]{0,31}',
    words: '1 to 32 lower-case letters, digits or _, a letter first',
  },
  name: {
    shape: '(?!\\.{1,2}(?:/|$))[a-zA-Z0-9._-]{1,128}',
    words: '1 to 128 letters, digits, ., - or _',
  },
  extension: { shape: '[a-zA-Z0-9]{1,16}', words: '1 to 16 letters or digits' },
} as const

type Part = keyof typeof PARTS

const FOLDER_SHAPE = `${PARTS.project.shape}/${PARTS.kind.shape}/${PARTS.name.shape}`
const FOLDER = new RegExp(`^${FOLDER_SHAPE}$`)
const FINISHED_FILE = new RegExp(
  `^${FOLDER_SHAPE}/(?:latest|v[1-9][0-9]*)\\.${PARTS.extension.shape}$`,
)

const refusalOf = (part: Part, value: string): string | null =>
  new RegExp(`^${PARTS[part].shape}$`).test(value)
    ? null
    : `an asset’s ${part} is ${PARTS[part].words}`

export type AssetFolder = { readonly game: string; readonly type: string; readonly name: string }

export const AssetFolder = {
  /** Whether `folder` is spelled `<project>/<kind>/<name>`. */
  isOne: (folder: string): boolean => FOLDER.test(folder),

  /** Whether `key` is an asset's own file: `latest.<ext>` or `v<number>.<ext>` in its folder. */
  holdsFinishedFile: (key: string): boolean => FINISHED_FILE.test(key),

  projectRefusal: (project: string): string | null => refusalOf('project', project),

  /** Which part of the path is out of shape, in words, or null when each keeps it. */
  refusal: ({ game, type, name, ext }: AssetFolder & { readonly ext?: string }): string | null =>
    refusalOf('project', game) ??
    refusalOf('kind', type) ??
    refusalOf('name', name) ??
    (ext === undefined ? null : refusalOf('extension', ext)),

  /** Refuses the request when a part of the path is out of shape. */
  hold: (path: AssetFolder & { readonly ext: string }): void => {
    const refusal = AssetFolder.refusal(path)
    if (refusal !== null) refuse(400, 'bad_asset', refusal)
  },
} as const
