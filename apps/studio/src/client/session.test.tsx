// Rules: information-architecture.md, What a press does.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { continueWithGoogle, emailSignInLink, signedIn, signOut } from './session'

/** What the studio answers. The auth client takes the page's `fetch` as it is made, so this stands in its place first. */
const studio = vi.hoisted(() => {
  const answers = { answer: vi.fn<() => Promise<Response>>() }
  vi.stubGlobal('fetch', async () => answers.answer())
  return answers
})
const away = async (): Promise<Response> => {
  throw new TypeError('Failed to fetch')
}
const broken = async () => Response.json({ message: 'broken' }, { status: 500 })

describe('session', () => {
  const forget = vi.spyOn(signedIn, 'forget')
  beforeEach(() => forget.mockClear())

  it.each([
    ['away', away],
    ['broken', broken],
  ])('answers that a way in failed when the studio is %s', async (_how, answer) => {
    studio.answer.mockImplementation(answer)
    expect(await emailSignInLink('ana@studio.test')).toBe(false)
    expect(await continueWithGoogle()).toBe(false)
    expect(studio.answer).toHaveBeenCalled()
  })

  it.each([
    ['away', away],
    ['broken', broken],
  ])('stays signed in when the studio is %s as the reader signs out', async (_how, answer) => {
    studio.answer.mockImplementation(answer)
    expect(await signOut()).toBe(false)
    expect(forget).not.toHaveBeenCalled()
  })

  it('forgets who was signed in once signed out', async () => {
    studio.answer.mockImplementation(async () => Response.json({ success: true }))
    expect(await signOut()).toBe(true)
    expect(forget).toHaveBeenCalledOnce()
  })
})
