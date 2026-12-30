// The files of one owner's folder that only its own route answers, each kept once by its bytes
// (docs/specs/010-audition/audition.md, Who may open a game; docs/specs/011-games/games.md).
import { FILE_NAME } from '../../shared/audition/soundChoice'
import { sha256Hex } from '../../shared/kernel'
import { refuse } from '../errors'
import { AssetMedia } from './assetMedia'
import { retryTransientR2Op } from './retryTransientR2Op'
import { serveObject } from './serveObject'

/** A film of a whole round is the largest file a game has. */
const LARGEST = 24 * 1024 * 1024

/** The keeper of the files under `folder`, one folder in it for each `id`. */
export const privateFiles = (folder: string) => {
  const folderOf = (id: string): string => `${folder}/${id}/`

  /** Every file there, by name, with when it came. */
  const list = async (bucket: R2Bucket, id: string): Promise<ReadonlyMap<string, Date>> => {
    const prefix = folderOf(id)
    const files = new Map<string, Date>()
    let cursor: string | undefined
    do {
      const page: R2Objects = await retryTransientR2Op(
        () => bucket.list({ prefix, ...(cursor === undefined ? {} : { cursor }) }),
        { label: 'list the files of a game' },
      )
      for (const { key, uploaded } of page.objects) files.set(key.slice(prefix.length), uploaded)
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor !== undefined)
    return files
  }

  const namesOf = async (bucket: R2Bucket, id: string): Promise<ReadonlySet<string>> =>
    new Set((await list(bucket, id)).keys())

  /** Keeps a file under the name its bytes give it, and answers that name. */
  const keep = async (
    bucket: R2Bucket,
    id: string,
    { data, ext }: { readonly data: ArrayBuffer; readonly ext: string },
  ): Promise<string> => {
    if (data.byteLength > LARGEST)
      return refuse(413, 'bad_asset', `a file holds at most ${LARGEST / 1024 / 1024} MB`)
    const contentType = AssetMedia.contentTypeOf({ type: folder, ext, data })
    if (!contentType.ok) return refuse(415, 'bad_asset', contentType.violation)
    const name = `${await sha256Hex(data)}.${ext}`
    await retryTransientR2Op(
      () =>
        bucket.put(folderOf(id) + name, data, {
          httpMetadata: { contentType: contentType.value },
        }),
      { label: 'put a file of a game' },
    )
    return name
  }

  /** A file as an answer that its browser asks for anew each time, so that a withdrawal holds at once. */
  const answer = async (
    bucket: R2Bucket,
    id: string,
    name: string,
    request: Request,
  ): Promise<Response | null> => {
    if (!FILE_NAME.test(name)) return null
    const headers = { 'Cache-Control': 'private, no-cache', ETag: `"${name}"` }
    if (request.headers.get('if-none-match') === headers.ETag)
      return new Response(null, { status: 304, headers })
    return serveObject(bucket, folderOf(id) + name, {
      range: request.headers.get('range'),
      cacheHeaders: () => headers,
    })
  }

  /** A file's bytes, or null when there is no such file. */
  const read = async (
    bucket: R2Bucket,
    id: string,
    name: string,
  ): Promise<Uint8Array<ArrayBuffer> | null> => {
    const kept = await retryTransientR2Op(() => bucket.get(folderOf(id) + name), {
      label: 'read a file of a game',
    })
    return kept === null ? null : new Uint8Array(await kept.arrayBuffer())
  }

  const remove = async (bucket: R2Bucket, id: string, names: readonly string[]): Promise<void> => {
    await retryTransientR2Op(() => bucket.delete(names.map((name) => folderOf(id) + name)), {
      label: 'remove files of a game',
    })
  }

  return { list, namesOf, keep, answer, read, remove } as const
}
