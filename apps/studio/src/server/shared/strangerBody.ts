// What somebody without a session may send in a body: a few short words, counted as the bytes come.
import { boundedBytes, isPlainObject, Json } from '../../shared/kernel'
import { refuse } from '../errors'

/** The largest such body, in bytes. */
const STRANGER_BODY_MOST = 4 * 1024

/** The body's text, or a 413 past the ceiling. */
export const strangerText = async (request: Request): Promise<string> => {
  const bytes = await boundedBytes(request, STRANGER_BODY_MOST)
  if (bytes === null) return refuse(413, 'bad_request', 'That is more than this needs')
  return new TextDecoder().decode(bytes)
}

/** The fields of a JSON body, each still to be checked by its reader; none when it is no JSON object. */
export const strangerFields = async (
  request: Request,
): Promise<Readonly<Record<string, unknown>>> => {
  const parsed = Json.parse(await strangerText(request))
  return parsed.ok && isPlainObject(parsed.value) ? parsed.value : {}
}
