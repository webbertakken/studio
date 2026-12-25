// A game's files (docs/specs/010-audition/audition.md, Who may open a game): each kept once, by its bytes, in the folder
// of its game, and answered to nobody whose standing was not checked for this very request.
import { refuse } from '../../../server/errors'
import { AssetMedia } from '../../../server/storage/assetMedia'
import { retryTransientR2Op } from '../../../server/storage/retryTransientR2Op'
import { serveObject } from '../../../server/storage/serveObject'
import { AUDITION_FOLDER } from '../../../shared/audition/auditionApi'
import { FILE_NAME } from '../../../shared/audition/soundChoice'
import { sha256Hex } from '../../../shared/kernel'

/** A film of a whole round is the largest file a game has. */
const LARGEST = 24 * 1024 * 1024

const folderOf = (gameId: string): string => `${AUDITION_FOLDER}/${gameId}/`

/** Every file a game has, by name. */
const namesOf = async (bucket: R2Bucket, gameId: string): Promise<ReadonlySet<string>> => {
  const prefix = folderOf(gameId)
  const names = new Set<string>()
  let cursor: string | undefined
  do {
    const page: R2Objects = await retryTransientR2Op(
      () => bucket.list({ prefix, ...(cursor === undefined ? {} : { cursor }) }),
      { label: 'list the files of a game' },
    )
    for (const { key } of page.objects) names.add(key.slice(prefix.length))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor !== undefined)
  return names
}

/** Keeps a file under the name its bytes give it, and answers that name. */
const keep = async (
  bucket: R2Bucket,
  gameId: string,
  { data, ext }: { readonly data: ArrayBuffer; readonly ext: string },
): Promise<string> => {
  if (data.byteLength > LARGEST)
    return refuse(413, 'bad_asset', `a file holds at most ${LARGEST / 1024 / 1024} MB`)
  const contentType = AssetMedia.contentTypeOf({ type: AUDITION_FOLDER, ext, data })
  if (!contentType.ok) return refuse(415, 'bad_asset', contentType.violation)
  const name = `${await sha256Hex(data)}.${ext}`
  await retryTransientR2Op(
    () =>
      bucket.put(folderOf(gameId) + name, data, {
        httpMetadata: { contentType: contentType.value },
      }),
    { label: 'put a file of a game' },
  )
  return name
}

/** A file as an answer that its browser asks for anew each time, so that a withdrawal holds at once. */
const answer = async (
  bucket: R2Bucket,
  gameId: string,
  name: string,
  request: Request,
): Promise<Response | null> => {
  if (!FILE_NAME.test(name)) return null
  const headers = { 'Cache-Control': 'private, no-cache', ETag: `"${name}"` }
  if (request.headers.get('if-none-match') === headers.ETag)
    return new Response(null, { status: 304, headers })
  return serveObject(bucket, folderOf(gameId) + name, {
    range: request.headers.get('range'),
    cacheHeaders: () => headers,
  })
}

/** A file's bytes, or null when the game has no such file. */
const read = async (
  bucket: R2Bucket,
  gameId: string,
  name: string,
): Promise<Uint8Array<ArrayBuffer> | null> => {
  const kept = await retryTransientR2Op(() => bucket.get(folderOf(gameId) + name), {
    label: 'read a file of a game',
  })
  return kept === null ? null : new Uint8Array(await kept.arrayBuffer())
}

export const GameFiles = { namesOf, keep, answer, read } as const
