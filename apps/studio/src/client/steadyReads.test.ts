// Rules: information-architecture.md, When the studio cannot be reached.
import { notFound, redirect } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'
import { createSteadyReads, type ReadArguments } from './steadyReads'

const jobsPage = (page: number, overrides: Partial<ReadArguments> = {}): ReadArguments => ({
  route: { id: '/jobs' },
  params: {},
  deps: { page },
  context: { me: { id: 'ada' } },
  preload: false,
  abortController: new AbortController(),
  ...overrides,
})

const setUp = () => {
  const askAgain = vi.fn<() => Promise<{ id: string } | null>>(async () => ({ id: 'ada' }))
  const reads = createSteadyReads(askAgain)
  const load = vi.fn<(from: ReadArguments) => Promise<string>>()
  const told = vi.fn()
  reads.subscribe(told)
  return { askAgain, load, read: reads.steady(load), reads, told }
}

const AWAY = new Error('the studio is away')

describe('a steady read', () => {
  it('answers what it reads', async () => {
    const { load, read, reads } = setUp()
    load.mockResolvedValueOnce('two jobs')

    expect(await read(jobsPage(1))).toBe('two jobs')
    expect(reads.behind().size).toBe(0)
  })

  it('answers what it read last when reading again fails, and says it is behind until it is not', async () => {
    const { load, read, reads, told } = setUp()
    load.mockResolvedValueOnce('two jobs').mockRejectedValueOnce(AWAY).mockResolvedValueOnce('none')
    await read(jobsPage(1))

    expect(await read(jobsPage(1))).toBe('two jobs')
    expect([...reads.behind()]).toEqual(['/jobs'])
    expect(await read(jobsPage(1))).toBe('none')
    expect(reads.behind().size).toBe(0)
    expect(told).toHaveBeenCalledTimes(2)
  })

  it('fails when it never read this page, or read it for someone else', async () => {
    const { load, read, reads } = setUp()
    load.mockResolvedValueOnce('two jobs').mockRejectedValue(AWAY)
    await read(jobsPage(1))

    await expect(read(jobsPage(2))).rejects.toThrow(AWAY)
    await expect(read(jobsPage(1, { context: { me: { id: 'bo' } } }))).rejects.toThrow(AWAY)
    expect(reads.behind().size).toBe(0)
  })

  it('counts each route by itself', async () => {
    const { load, read, reads } = setUp()
    load
      .mockResolvedValueOnce('two jobs')
      .mockRejectedValueOnce(AWAY)
      .mockResolvedValueOnce('two machines')
    await read(jobsPage(1))
    await read(jobsPage(1))
    await read(jobsPage(1, { route: { id: '/machines' } }))

    expect([...reads.behind()]).toEqual(['/jobs'])
  })

  it('answers what it was given for want of a first read, and what it read last after one', async () => {
    const { load, reads } = setUp()
    const read = reads.steady(load, { of: () => 'the rail', otherwise: 'no apps' })
    load.mockRejectedValueOnce(AWAY).mockResolvedValueOnce('two apps').mockRejectedValueOnce(AWAY)

    expect(await read(jobsPage(1))).toBe('no apps')
    expect(reads.behind().size).toBe(1)
    expect(await read(jobsPage(2))).toBe('two apps')
    expect(await read(jobsPage(3))).toBe('two apps')
  })

  it('sends whoever is no longer signed in to sign in', async () => {
    const { askAgain, load, read } = setUp()
    load.mockResolvedValueOnce('two jobs').mockRejectedValueOnce(new Error('Sign in first'))
    askAgain.mockResolvedValueOnce(null)
    await read(jobsPage(1))

    await expect(read(jobsPage(1))).rejects.toMatchObject({ options: { to: '/sign-in' } })
  })

  it('answers what it read last when the studio cannot say who is signed in either', async () => {
    const { askAgain, load, read } = setUp()
    load.mockResolvedValueOnce('two jobs').mockRejectedValueOnce(AWAY)
    askAgain.mockRejectedValueOnce(AWAY)
    await read(jobsPage(1))

    expect(await read(jobsPage(1))).toBe('two jobs')
  })

  it.each([
    ['a page that is gone', notFound()],
    ['a page that sends elsewhere', redirect({ to: '/' })],
  ])('passes %s on', async (_, answer) => {
    const { load, read } = setUp()
    load.mockResolvedValueOnce('two jobs').mockRejectedValueOnce(answer)
    await read(jobsPage(1))

    await expect(read(jobsPage(1))).rejects.toBe(answer)
  })

  it.each([
    ['only looks ahead', { preload: true }],
    ['nobody waits for any more', { abortController: abortedController() }],
  ])('leaves alone a failure of a read that %s', async (_, overrides) => {
    const { askAgain, load, read, reads } = setUp()
    load.mockResolvedValueOnce('two jobs').mockRejectedValueOnce(AWAY)
    await read(jobsPage(1))

    await expect(read(jobsPage(1, overrides))).rejects.toThrow(AWAY)
    expect(askAgain).not.toHaveBeenCalled()
    expect(reads.behind().size).toBe(0)
  })
})

function abortedController() {
  const controller = new AbortController()
  controller.abort()
  return controller
}
