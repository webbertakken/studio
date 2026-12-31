// @own-process: hands Node's Blob to the DOM's FileReader, which takes one of its own realm alone
import type { Options } from 'modern-screenshot'
import { afterEach, describe, expect, it, vi } from 'vitest'

/** The capture's context: the root and the options it was created with, as `domToCanvas` reads them. */
type FakeContext = Options & {
  readonly node: Node
  sandbox?: HTMLIFrameElement
  drawImageCount?: number
}
/** What the capture draws; jsdom cannot encode it, so the fake carries its size only. */
type FakeCanvas = { readonly width: number; readonly height: number }
const { domToCanvas, createContext } = vi.hoisted(() => ({
  domToCanvas: vi.fn<(context: FakeContext) => Promise<FakeCanvas>>(),
  createContext: vi.fn(async (node: Node, options: Options): Promise<FakeContext> => ({
    node,
    ...options,
  })),
}))
vi.mock('modern-screenshot', () => ({ domToCanvas, createContext }))

const { captureScreen } = await import('./screenshot')
const { CAPTURE_SHIFT_ATTRIBUTE } = await import('./captureLayout')
const { CAPTURE_PSEUDO_ATTRIBUTE } = await import('./capturePseudoStyles')
const { CAPTURE_ONE_LINE_ATTRIBUTE } = await import('./captureLines')
const { CAPTURE_ONE_ROW_ATTRIBUTE } = await import('./captureRows')
const { CAPTURE_SCROLLBARS_ATTRIBUTE } = await import('./captureScrollbars')

/** jsdom has no font loading: the page's fonts have loaded. */
const PAGE_FONTS = { ready: Promise.resolve() }
Object.defineProperty(document, 'fonts', { configurable: true, value: PAGE_FONTS })

/** jsdom lays out no text: a Range answers the line boxes given, none by default. */
const lineBoxes = vi.hoisted(() => ({ tops: [] as number[] }))
Object.defineProperty(Range.prototype, 'getClientRects', {
  configurable: true,
  value: () => lineBoxes.tops.map((top) => ({ top, width: 40 })),
})

/** What the capture returns; jsdom cannot encode it, so these tests read the call, not the image. */
const captured = (): FakeCanvas => ({ width: 10, height: 10 })
const captureIgnoringEncoding = (root: HTMLElement) => captureScreen(root).catch(() => undefined)

describe('captureScreen', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    lineBoxes.tops = []
    vi.clearAllMocks()
  })

  it('keeps one-line text on one line in the copy, and leaves the page itself unmarked', async () => {
    document.body.innerHTML = '<h1 id="title">Word Games</h1>'
    lineBoxes.tops = [12]
    let whiteSpace: string | undefined
    domToCanvas.mockImplementationOnce(async (options) => {
      const copy = options.node.cloneNode(true) as HTMLElement
      await options.onCloneNode!(copy)
      whiteSpace = (copy.querySelector('h1') as HTMLElement).style.whiteSpace
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(whiteSpace).toBe('nowrap')
    expect(document.querySelector(`[${CAPTURE_ONE_LINE_ATTRIBUTE}]`)).toBeNull()
  })

  it('draws a picture of ::before or ::after, which the library leaves an address in a stylesheet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(
        async () => new Response('x', { headers: { 'content-type': 'image/avif' } }),
      ),
    )
    let rules: string | null | undefined
    domToCanvas.mockImplementationOnce(async (options) => {
      const image = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      const sheet = document.createElement('style')
      sheet.textContent = `.paper::after { background-image: url("${location.origin}/paper.avif") }`
      image.append(sheet)
      await options.onCreateForeignObjectSvg!(image)
      rules = sheet.textContent
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(rules).toBe(
      `.paper::after { background-image: url("data:image/avif;base64,${btoa('x')}") }`,
    )
  })

  it('keeps a bar of chips the reader sees on one row on one row in the copy', async () => {
    document.body.innerHTML =
      '<div id="bar" style="display: flex; flex-wrap: wrap"><label>All</label><label>Features</label></div>'
    for (const chip of document.querySelectorAll('label')) {
      chip.getBoundingClientRect = () => ({ top: 0, bottom: 40, height: 40 }) as DOMRect
    }
    let flexWrap: string | undefined
    domToCanvas.mockImplementationOnce(async (options) => {
      const copy = options.node.cloneNode(true) as HTMLElement
      await options.onCloneNode!(copy)
      flexWrap = (copy.querySelector('#bar') as HTMLElement).style.flexWrap
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(flexWrap).toBe('nowrap')
    expect(document.querySelector(`[${CAPTURE_ONE_ROW_ATTRIBUTE}]`)).toBeNull()
  })

  it('captures the body without its default margin and without the form of the report', async () => {
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    const [root, options] = createContext.mock.calls[0]!
    expect(root).toBe(document.body)
    expect(options.style).toEqual({ margin: '0' })
    const form = document.createElement('dialog')
    expect(options.filter?.(form)).toBe(true)
    form.setAttribute('data-report-form', '')
    expect(options.filter?.(form)).toBe(false)
  })

  it('lends a 3D canvas the picture read after its scene drew, for the capture only', async () => {
    const scene = document.createElement('canvas')
    scene.toDataURL = () => 'data:image/png;base64,SCENE'
    document.body.append(scene)
    let seenDuringCapture: string | undefined
    domToCanvas.mockImplementationOnce(async () => {
      seenDuringCapture = scene.toDataURL()
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(seenDuringCapture).toBe('data:image/png;base64,SCENE')
  })
})

describe('captureScreen, what the reader sees', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  const sizeViewport = (width: number, height: number, pixelRatio: number) => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(width)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(height)
    vi.spyOn(document.body, 'clientWidth', 'get').mockReturnValue(width - 10)
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(pixelRatio)
  }

  it('captures the viewport at its own proportions, scaled to at most 1,600 px', async () => {
    sizeViewport(1437, 1055, 1.25)
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    const options = createContext.mock.calls[0]![1]
    expect(options).toMatchObject({ width: 1437, height: 1055 })
    expect(options.scale).toBeCloseTo(1600 / 1437, 6)
  })

  it('captures a phone viewport at its device pixels when they fit', async () => {
    sizeViewport(390, 844, 1.5)
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    expect(createContext.mock.calls[0]![1]).toMatchObject({ width: 390, height: 844, scale: 1.5 })
  })

  it('draws scrolled containers where the reader scrolled them', async () => {
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    expect(createContext.mock.calls[0]![1].features).toEqual({ restoreScrollPosition: true })
  })

  it('moves the copy of a scrolled page, and leaves the page itself unmarked', async () => {
    document.body.innerHTML = '<main id="page">Page</main>'
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(900)
    let markedDuringCapture: string | null = null
    domToCanvas.mockImplementationOnce(async (options) => {
      markedDuringCapture = document.getElementById('page')!.getAttribute(CAPTURE_SHIFT_ATTRIBUTE)
      const copy = document.getElementById('page')!.cloneNode(true) as HTMLElement
      await options.onCloneEachNode!(copy)
      expect(copy.style.transform).toBe('translate(0px, -900px)')
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(markedDuringCapture).toBe('0,-900')
    expect(document.querySelector(`[${CAPTURE_SHIFT_ATTRIBUTE}]`)).toBeNull()
  })

  it('keeps a bullet its own colour in the copy, and leaves the page itself unmarked', async () => {
    document.body.innerHTML = '<ul><li id="update">Settings sit in tabs</li></ul>'
    const item = document.getElementById('update')!
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      if (element !== item) return real(element, pseudo)
      const color = pseudo === '::marker' ? 'rgb(255, 96, 155)' : 'rgb(214, 189, 198)'
      const values: Partial<Record<string, string>> = { display: 'list-item', color }
      return { getPropertyValue: (name: string) => values[name] ?? '' } as CSSStyleDeclaration
    })
    let rules: string | null | undefined
    domToCanvas.mockImplementationOnce(async (options) => {
      const copy = options.node.cloneNode(true) as HTMLElement
      await options.onCloneNode!(copy)
      const bullet = copy.querySelector('li')!
      rules = copy.querySelector('style')?.textContent
      expect(rules).toBe(`.${bullet.classList[0]}::marker { color: rgb(255, 96, 155) }`)
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(rules).toBeDefined()
    expect(document.querySelector(`[${CAPTURE_PSEUDO_ATTRIBUTE}]`)).toBeNull()
  })

  it('gives a panel that fits its words no scrollbar, and the words their width on screen', async () => {
    document.body.innerHTML = '<aside style="overflow-y: auto">The house wins this one</aside>'
    vi.stubGlobal('devicePixelRatio', 1.25)
    let drawn: { panel: string | undefined; rules: string | null | undefined } | undefined
    domToCanvas.mockImplementationOnce(async (options) => {
      const copy = options.node.cloneNode(true) as HTMLElement
      await options.onCloneNode!(copy)
      drawn = {
        panel: copy.querySelector('aside')?.style.overflowY,
        rules: copy.querySelector('style')?.textContent,
      }
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(drawn).toEqual({
      panel: 'hidden',
      rules: '*, *::before, *::after { text-rendering: geometricPrecision !important }',
    })
    expect(document.querySelector(`[${CAPTURE_SCROLLBARS_ATTRIBUTE}]`)).toBeNull()
  })

  it('leaves the page unmarked when the capture fails', async () => {
    document.body.innerHTML = '<main id="page" style="overflow: auto">Page</main>'
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(900)
    domToCanvas.mockRejectedValueOnce(new Error('tainted'))

    await expect(captureScreen(document.body)).rejects.toThrow('tainted')

    expect(document.querySelector(`[${CAPTURE_SHIFT_ATTRIBUTE}]`)).toBeNull()
    expect(document.querySelector(`[${CAPTURE_PSEUDO_ATTRIBUTE}]`)).toBeNull()
    expect(document.querySelector(`[${CAPTURE_ONE_LINE_ATTRIBUTE}]`)).toBeNull()
    expect(document.querySelector(`[${CAPTURE_ONE_ROW_ATTRIBUTE}]`)).toBeNull()
    expect(document.querySelector(`[${CAPTURE_SCROLLBARS_ATTRIBUTE}]`)).toBeNull()
  })
})

describe('captureScreen, what it leaves out', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
  })

  it('leaves out what a reader never sees: the noscript summary, scripts and templates', async () => {
    document.body.innerHTML =
      '<noscript data-site-summary><div><h1>Minis.gg</h1></div></noscript>' +
      '<script>void 0</script><template><p>later</p></template><div id="root">Game</div>'
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    const { filter } = createContext.mock.calls[0]![1] as { filter: (node: Node) => boolean }
    expect(filter(document.querySelector('noscript')!)).toBe(false)
    expect(filter(document.querySelector('script')!)).toBe(false)
    expect(filter(document.querySelector('template')!)).toBe(false)
    expect(filter(document.getElementById('root')!)).toBe(true)
  })

  it('draws a picture through its image alone, the rendition the browser chose', async () => {
    document.body.innerHTML =
      '<picture><source type="image/avif" srcset="/art-480.avif 480w" />' +
      '<img src="/art.webp" alt="Dudo" /></picture>' +
      '<video><source src="/clip.webm" /></video>'
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    const { filter } = createContext.mock.calls[0]![1] as { filter: (node: Node) => boolean }
    expect(filter(document.querySelector('picture > source')!)).toBe(false)
    expect(filter(document.querySelector('picture > img')!)).toBe(true)
    expect(filter(document.querySelector('picture')!)).toBe(true)
    expect(filter(document.querySelector('video > source')!)).toBe(true)
  })
})

describe('captureScreen, never blocking typing', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it("copies the standard properties only, never the theme's custom properties", async () => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
      element === document.documentElement
        ? (['color', '--color-red-500', 'display', '--tw-shadow'] as unknown as CSSStyleDeclaration)
        : real(element, pseudo),
    )
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    expect(createContext.mock.calls[0]![1].includeStyleProperties).toEqual(['color', 'display'])
  })

  it('gives the copy a sandbox that has finished loading, left out of the picture', async () => {
    let sandboxDuringCapture: { loaded: boolean; inPicture: boolean } | undefined
    domToCanvas.mockImplementationOnce(async (context: FakeContext) => {
      const sandbox = context.sandbox!
      sandboxDuringCapture = {
        loaded: sandbox.isConnected && sandbox.contentDocument?.readyState === 'complete',
        inPicture: (context.filter as (node: Node) => boolean)(sandbox),
      }
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(sandboxDuringCapture).toEqual({ loaded: true, inPicture: false })
  })

  it('removes the sandbox when the capture ends, failed or not', async () => {
    domToCanvas.mockRejectedValueOnce(new Error('tainted'))

    await expect(captureScreen(document.body)).rejects.toThrow('tainted')

    expect(document.querySelector('iframe')).toBeNull()
  })

  it('hands the main thread back between nodes once a slice is spent', async () => {
    document.body.innerHTML = '<main id="page">Page</main>'
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const handedBack: unknown[] = []
    domToCanvas.mockImplementationOnce(async (options) => {
      const copy = document.getElementById('page')!.cloneNode(true)
      handedBack.push(options.onCloneEachNode!(copy))
      clock += 50
      const resumed = options.onCloneEachNode!(copy)
      handedBack.push(resumed)
      await resumed
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(handedBack[0]).toBeUndefined()
    expect(handedBack[1]).toBeInstanceOf(Promise)
  })
})

describe('captureScreen, pictures from another origin', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('fetches them afresh for the capture, and leaves the page’s own to the library', async () => {
    const fetcher = vi.fn(
      async () => new Response('photo', { headers: { 'content-type': 'image/jpeg' } }),
    )
    vi.stubGlobal('fetch', fetcher)
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    const { fetchFn } = createContext.mock.calls[0]![1] as {
      fetchFn: (url: string) => Promise<string | false>
    }
    await expect(fetchFn(`${location.origin}/art.webp`)).resolves.toBe(false)
    await expect(fetchFn('https://files.studio.test/pictures/p/photo.jpg')).resolves.toMatch(
      /^data:image\/jpeg;base64,/,
    )
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

describe('captureScreen, waiting for the page’s pictures', () => {
  afterEach(() => vi.clearAllMocks())

  it('waits a second at most for pictures to load, then fetches with the full timeout', async () => {
    let timeoutDuringCopy: unknown
    domToCanvas.mockImplementationOnce(async (context: FakeContext) => {
      timeoutDuringCopy = context.timeout
      return captured()
    })

    await captureIgnoringEncoding(document.body)

    expect(createContext.mock.calls[0]![1]).toMatchObject({ timeout: 1000 })
    expect(timeoutDuringCopy).toBe(30_000)
  })
})

describe('captureScreen, the icon font on WebKit', () => {
  const SAFARI_IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1'
  const CHROME_ANDROID =
    'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36'

  afterEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  const redrawsSeen = async (userAgent: string) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    let redraws: unknown
    domToCanvas.mockImplementationOnce(async (context: FakeContext) => {
      redraws = context.drawImageCount
      return captured()
    })
    await captureIgnoringEncoding(document.body)
    return redraws
  }

  it('redraws the picture on WebKit until the fonts inside it have decoded', async () => {
    expect(await redrawsSeen(SAFARI_IPHONE)).toBe(5)
  })

  it('draws once elsewhere', async () => {
    expect(await redrawsSeen(CHROME_ANDROID)).toBeUndefined()
  })

  it('starts the copy only once the page’s own fonts have loaded', async () => {
    const order: string[] = []
    const ready = new Promise<void>((resolve) =>
      setTimeout(() => {
        order.push('fonts loaded')
        resolve()
      }, 50),
    )
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } })
    createContext.mockImplementationOnce(async (node: Node, options: Options) => {
      order.push('copy started')
      return { node, ...options }
    })
    domToCanvas.mockResolvedValueOnce(captured())

    await captureIgnoringEncoding(document.body)

    expect(order).toEqual(['fonts loaded', 'copy started'])
    Object.defineProperty(document, 'fonts', { configurable: true, value: PAGE_FONTS })
  })
})
