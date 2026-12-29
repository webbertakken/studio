// Rules: information-architecture.md, When the studio cannot be reached; Sign in.
import { describe, expect, it, vi } from 'vitest'
import type { Me } from '../shared/team'
import { ASK_AGAIN_AFTER_MS, createSignedIn, NO_ONE_HOLDS_MS } from './signedIn'

const ada: Me = {
  id: 'ada',
  name: 'Ada',
  email: 'ada@studio.test',
  image: null,
  role: 'member',
}

const setUp = () => {
  const clock = { ms: 1_000_000 }
  const ask = vi.fn<() => Promise<Me | null>>()
  const signedIn = createSignedIn(ask, () => clock.ms)
  const changed = vi.fn()
  signedIn.onChanged(changed)
  return { ask, changed, signedIn, pass: (ms: number) => (clock.ms += ms) }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('who is signed in', () => {
  it('is waited for by the first page', async () => {
    const { ask, signedIn } = setUp()
    ask.mockResolvedValueOnce(ada)

    expect(await signedIn.me()).toEqual(ada)
  })

  it('is not asked again while the answer holds', async () => {
    const { ask, signedIn, pass } = setUp()
    ask.mockResolvedValue(ada)
    await signedIn.me()
    pass(ASK_AGAIN_AFTER_MS - 1)

    expect(await signedIn.me()).toEqual(ada)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('is asked again behind a later page, which never waits for it', async () => {
    const { ask, changed, signedIn, pass } = setUp()
    ask.mockResolvedValueOnce(ada).mockReturnValue(new Promise(() => undefined))
    await signedIn.me()
    pass(ASK_AGAIN_AFTER_MS)

    expect(await signedIn.me()).toEqual(ada)
    expect(await signedIn.me()).toEqual(ada)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(changed).not.toHaveBeenCalled()
  })

  it.each([
    ['has signed out elsewhere', null],
    ['became the owner', { ...ada, role: 'owner' as const }],
  ])('is told when who was signed in %s', async (_, answer) => {
    const { ask, changed, signedIn, pass } = setUp()
    ask.mockResolvedValueOnce(ada).mockResolvedValueOnce(answer)
    await signedIn.me()
    pass(ASK_AGAIN_AFTER_MS)
    await signedIn.me()
    await settled()

    expect(changed).toHaveBeenCalledTimes(1)
    expect(await signedIn.me()).toEqual(answer)
  })

  it('stays as it was when the question fails, and is asked again by the next page', async () => {
    const { ask, changed, signedIn, pass } = setUp()
    ask.mockResolvedValueOnce(ada).mockRejectedValue(new Error('the studio is away'))
    await signedIn.me()
    pass(ASK_AGAIN_AFTER_MS)
    await signedIn.me()
    await settled()

    expect(await signedIn.me()).toEqual(ada)
    expect(ask).toHaveBeenCalledTimes(3)
    expect(changed).not.toHaveBeenCalled()
  })

  it('fails the first page when the studio cannot say', async () => {
    const { ask, signedIn } = setUp()
    ask.mockRejectedValueOnce(new Error('the studio is away')).mockResolvedValueOnce(ada)

    await expect(signedIn.me()).rejects.toThrow('the studio is away')
    expect(await signedIn.me()).toEqual(ada)
  })

  it('is asked once on the way to sign-in, and again by whoever comes later', async () => {
    const { ask, changed, signedIn, pass } = setUp()
    ask.mockResolvedValueOnce(null).mockResolvedValueOnce(ada)

    expect(await signedIn.me()).toBeNull()
    expect(await signedIn.me()).toBeNull()
    expect(ask).toHaveBeenCalledTimes(1)

    pass(NO_ONE_HOLDS_MS)
    expect(await signedIn.me()).toEqual(ada)
    expect(changed).not.toHaveBeenCalled()
  })

  it('is no longer known once forgotten, whatever a question under way still answers', async () => {
    const { ask, signedIn, pass } = setUp()
    const { promise: late, resolve: answerLate } = Promise.withResolvers<Me>()
    ask.mockResolvedValueOnce(ada).mockReturnValueOnce(late).mockResolvedValueOnce(null)
    await signedIn.me()
    pass(ASK_AGAIN_AFTER_MS)
    await signedIn.me()
    signedIn.forget()
    answerLate(ada)
    await settled()

    expect(await signedIn.me()).toBeNull()
  })
})
