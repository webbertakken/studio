import type { WordCallRow } from './rows'
import type { WordCallRepository } from './wordCallRepository'

/** Writes down a call that was made and answered, whatever the limits say. Tests only. */
export const recordWordCall = async (calls: WordCallRepository, call: WordCallRow) => {
  const everything = { dayNeurons: Infinity, calls: Infinity, since: '' }
  await calls.reserve(call, everything)
  await calls.settle(call.id, call)
}
