// A choice as its row holds it: the pool and what was made more of are JSON.
import { SoundChoice } from '../../../shared/audition/soundChoice'
import { parseStored } from '../../../shared/storedJson'
import type { auditionSound } from './schema'

export const storedChoiceOf = ({
  pool,
  more,
  settled,
}: Pick<typeof auditionSound.$inferSelect, 'pool' | 'more' | 'settled'>): SoundChoice =>
  SoundChoice.stored.parse({ pool: parseStored(pool), more: parseStored(more), settled })
