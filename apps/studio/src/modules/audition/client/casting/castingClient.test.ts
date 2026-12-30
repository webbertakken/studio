// Rules: castings.md, The API and the command: `subject` stands in the body of a casting and of a wish, and in the address
// of a list; the words of a song have an address of their own.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Json } from '../../../../shared/kernel'
import { castingCalls } from './castingClient'

let last = { address: '', body: null as unknown }

vi.stubGlobal('fetch', async (address: string, init?: { body?: string }) => {
  const read = Json.parse(init?.body ?? 'null')
  last = { address, body: read.ok ? read.value : null }
  return new Response('{}', { status: 500 })
})
beforeEach(() => {
  last = { address: '', body: null }
})

describe.each([
  ['sound', 'sounds'],
  ['music', 'songs'],
] as const)('the castings of %s', (subject, at) => {
  const calls = castingCalls('g', subject)

  it('name what they are of', async () => {
    await calls.of('harbour')
    expect(last.address).toMatch(new RegExp(`/castings\\?subject=${subject}&moment=harbour$`))
    await calls.begin({ moments: ['harbour'] })
    expect(last.body).toEqual({ subject, moments: ['harbour'] })
    await calls.wish('slower', null)
    expect(last.body).toEqual({ subject, words: 'slower', moment: null })
  })

  it('have their words changed where they are kept', async () => {
    await calls.words('harbour', { name: 'Low Tide', prompt: 'Slow.' }, 'no drums')
    expect(last.address).toMatch(new RegExp(`/${at}/harbour/words$`))
  })
})
