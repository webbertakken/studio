import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CAPTURE_SANDBOX_ATTRIBUTE,
  captureStyleProperties,
  createCaptureSlicer,
  loadCaptureSandbox,
  yieldToMain,
} from './captureSlicing'

describe('captureStyleProperties', () => {
  it('keeps the standard properties in order and leaves out every custom property', () => {
    const computed = ['color', '--color-red-500', 'display', '--tw-shadow', 'margin-top']

    expect(captureStyleProperties(computed)).toEqual(['color', 'display', 'margin-top'])
  })
})

describe('createCaptureSlicer', () => {
  /** A clock the test moves by hand. */
  const clockAt = (start: number) => {
    let time = start
    return { now: () => time, advance: (ms: number) => (time += ms) }
  }

  it('lets the capture run on while its slice lasts', () => {
    const clock = clockAt(0)
    const yieldToMain = vi.fn(() => Promise.resolve())
    const slice = createCaptureSlicer(8, yieldToMain, clock.now)

    clock.advance(7)

    expect(slice()).toBeUndefined()
    expect(yieldToMain).not.toHaveBeenCalled()
  })

  it('hands the main thread back once the slice is spent', async () => {
    const clock = clockAt(0)
    const yieldToMain = vi.fn(() => Promise.resolve())
    const slice = createCaptureSlicer(8, yieldToMain, clock.now)

    clock.advance(8)
    const handedBack = slice()

    expect(handedBack).toBeInstanceOf(Promise)
    expect(yieldToMain).toHaveBeenCalledTimes(1)
    await handedBack
  })

  it('starts a fresh slice when the capture resumes', async () => {
    const clock = clockAt(0)
    const yieldToMain = vi.fn(() => {
      clock.advance(30)
      return Promise.resolve()
    })
    const slice = createCaptureSlicer(8, yieldToMain, clock.now)

    clock.advance(9)
    await slice()
    clock.advance(5)

    expect(slice()).toBeUndefined()
    expect(yieldToMain).toHaveBeenCalledTimes(1)
  })
})

describe('yieldToMain', () => {
  afterEach(() => vi.unstubAllGlobals())

  it("uses the browser's scheduler where it has one", async () => {
    const schedulerYield = vi.fn(() => Promise.resolve())
    vi.stubGlobal('scheduler', { yield: schedulerYield })

    await yieldToMain()

    expect(schedulerYield).toHaveBeenCalledTimes(1)
  })

  it('resumes in a new task where the scheduler is missing', async () => {
    vi.stubGlobal('scheduler', undefined)
    const order: string[] = []
    const resumed = yieldToMain().then(() => order.push('resumed'))
    await Promise.resolve()
    order.push('microtasks done')

    await resumed

    expect(order).toEqual(['microtasks done', 'resumed'])
  })
})

describe('loadCaptureSandbox', () => {
  afterEach(() => document.querySelectorAll('iframe').forEach((frame) => frame.remove()))

  it('answers once the frame has loaded, hidden and marked for the capture to leave out', async () => {
    const sandbox = await loadCaptureSandbox(document)

    expect(sandbox.isConnected).toBe(true)
    expect(sandbox.contentDocument?.body).not.toBeNull()
    expect(sandbox.hasAttribute(CAPTURE_SANDBOX_ATTRIBUTE)).toBe(true)
    expect(sandbox.style.visibility).toBe('hidden')
  })

  it('fails, leaving nothing behind, when the frame never loads', async () => {
    const detached = document.implementation.createHTMLDocument('no browsing context')

    await expect(loadCaptureSandbox(detached, 10)).rejects.toThrow('did not load')

    expect(detached.querySelector('iframe')).toBeNull()
  })
})
