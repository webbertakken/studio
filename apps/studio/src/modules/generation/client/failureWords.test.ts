// Rules: information-architecture.md (States): a failure says why in a few words.
import { describe, expect, it } from 'vitest'
import { failureLine, failureWords } from './failureWords'

describe('failureWords', () => {
  it.each([
    ['CUDA out of memory. Tried to allocate 2.00 GiB', 'the machine ran out of memory'],
    ['out of device memory', 'the machine ran out of memory'],
    ['worker disconnected', 'the machine went away'],
    ['timed out after 900 s', 'it took too long'],
    ['Request Moderated: content policy', 'the provider refused it'],
    [
      'Replicate failed: Prediction failed: Async prediction failed: ModelError: Service is temporarily unavailable. Please try again later. (E004) (1cah9wlWR9)',
      'the service was down',
    ],
    ['Cancelled by user', 'it was cancelled'],
    ['sd-cli exited with code 139', 'it stopped before it was done'],
    [null, 'it stopped before it was done'],
  ])('says %s in a few words', (error, words) => {
    expect(failureWords(error)).toBe(words)
  })
})

describe('failureLine', () => {
  it('is the reason in a few words, or the fault as it came when nobody has words for it', () => {
    expect(failureLine('CUDA out of memory. Tried to allocate 2.00 GiB')).toBe(
      'The machine ran out of memory',
    )
    expect(failureLine('sd-cli exited with code 139')).toBe('sd-cli exited with code 139')
  })
})
