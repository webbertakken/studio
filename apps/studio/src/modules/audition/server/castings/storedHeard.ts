import { Json } from '../../../../shared/kernel'
import { decodeHeardTake, type HeardTake } from '../../../../shared/types/audioJudge'

/** What the judge said of a take, as its row keeps it; null until it was heard. */
export const storedHeard = (json: string | null): HeardTake | null => {
  const parsed = Json.parse(json ?? '')
  const heard = parsed.ok ? decodeHeardTake(parsed.value) : parsed
  return heard.ok ? heard.value : null
}
