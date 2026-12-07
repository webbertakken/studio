// Captures every option × screen at desktop and phone (dark, reduced motion) and runs DOM probes.
// Usage: node scripts/capture.mts [round] [options=abcd]
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, type Page } from 'playwright'

const base = process.env.PROTOTYPE_URL ?? 'http://localhost:5300'
const round = process.argv[2] ?? 'r1'
const optionIds = (process.argv[3] ?? 'abcd').split('')
const screenIds = ['home', 'make', 'library', 'review', 'jobs', 'machines', 'models', 'settings']
const allViewports = [
  { name: 'desktop', width: 1440, height: 900, touch: false },
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'laptop', width: 1280, height: 800, touch: false },
  { name: 'tablet', width: 820, height: 1180, touch: true },
  { name: 'small', width: 320, height: 568, touch: true },
] as const
const viewports = process.env.ALL_VIEWPORTS ? allViewports : allViewports.slice(0, 2)

const outDir = new URL(`../captures/${round}/`, import.meta.url).pathname
mkdirSync(outDir, { recursive: true })

type Finding = { check: string; selector: string; value: string; threshold: string }

const probe = (page: Page, touch: boolean, width: number) =>
  page.evaluate(([isTouch, viewportWidth]) => {
    const findings: Array<{ check: string; selector: string; value: string; threshold: string }> = []
    const describe = (element: Element) => {
      const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
      const classes = element.getAttribute('class')?.split(' ').slice(0, 2).join('.') ?? ''
      return `${element.tagName.toLowerCase()}${classes ? `.${classes}` : ''} "${text}"`
    }
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const parse = (input: string) => {
      let colour = input
      if (!colour.startsWith('rgb') && paint) {
        if (colour === 'transparent' || colour === 'rgba(0, 0, 0, 0)') return { r: 0, g: 0, b: 0, a: 0 }
        paint.clearRect(0, 0, 1, 1)
        paint.fillStyle = colour
        paint.fillRect(0, 0, 1, 1)
        const [red = 0, green = 0, blue = 0, alpha = 0] = paint.getImageData(0, 0, 1, 1).data
        colour = `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`
      }
      const match = colour.match(/rgba?\(([^)]+)\)/)
      if (!match?.[1]) return null
      const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number)
      return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: parts[3] ?? 1 }
    }
    const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const channel = (value: number) => {
        const scaled = value / 255
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    const backgroundOf = (element: Element) => {
      let current: Element | null = element
      while (current) {
        const style = getComputedStyle(current)
        const colour = parse(style.backgroundColor)
        if (colour && colour.a > 0.5) return colour
        current = current.parentElement
      }
      return parse(getComputedStyle(document.body).backgroundColor) ?? { r: 0, g: 0, b: 0, a: 1 }
    }
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      const hiddenInDetails = element.closest('details:not([open])') && !element.closest('summary')
      let opacity = 1
      for (let current: Element | null = element; current; current = current.parentElement) opacity *= Number(getComputedStyle(current).opacity)
      return opacity > 0.05 && !hiddenInDetails && rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && !element.closest('.visually-hidden')
    }

    // Horizontal overflow
    const overflow = Math.max(document.documentElement.scrollWidth, window.innerWidth) - viewportWidth
    if (overflow > 0) findings.push({ check: 'h-scroll', selector: 'document', value: `${overflow}px`, threshold: '0' })

    // Text contrast and font size
    const textElements = new Set<Element>()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (node.textContent?.trim() && node.parentElement) textElements.add(node.parentElement)
    }
    for (const element of textElements) {
      if (!visible(element)) continue
      const style = getComputedStyle(element)
      const size = parseFloat(style.fontSize)
      if (size < 12) findings.push({ check: 'font-size', selector: describe(element), value: `${size}px`, threshold: '12px' })
      const foreground = parse(style.color)
      if (!foreground) continue
      const background = backgroundOf(element)
      const blended = {
        r: foreground.r * foreground.a + background.r * (1 - foreground.a),
        g: foreground.g * foreground.a + background.g * (1 - foreground.a),
        b: foreground.b * foreground.a + background.b * (1 - foreground.a),
      }
      let opacity = 1
      for (let current: Element | null = element; current; current = current.parentElement) opacity *= Number(getComputedStyle(current).opacity)
      const effective = {
        r: blended.r * opacity + background.r * (1 - opacity),
        g: blended.g * opacity + background.g * (1 - opacity),
        b: blended.b * opacity + background.b * (1 - opacity),
      }
      const [light, dark] = [luminance(effective), luminance(background)].sort((left, right) => right - left)
      const ratio = ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05)
      const weight = Number(style.fontWeight)
      const large = size >= 24 || (size >= 18.66 && weight >= 700)
      const needed = large ? 3 : 4.5
      if (ratio < needed) findings.push({ check: 'contrast', selector: describe(element), value: ratio.toFixed(2), threshold: String(needed) })
    }

    // Targets and covering
    const minimum = isTouch ? 44 : 24
    const interactive = document.querySelectorAll('a[href], button, input, textarea, summary, [role="tab"]')
    for (const element of interactive) {
      if (!visible(element)) continue
      const wrappingLabel = element.tagName === 'INPUT' ? element.closest('label') : null
      const html = (wrappingLabel ?? element) as HTMLElement
      const inSentence = html.closest('p') && html.tagName === 'A'
      const width = html.offsetWidth
      const height = html.offsetHeight
      if (!inSentence && (width < minimum || height < minimum)) {
        findings.push({ check: 'target', selector: describe(element), value: `${width}×${height}`, threshold: `${minimum}` })
      }
      const rect = element.getBoundingClientRect()
      let scroller: Element | null = element.parentElement
      while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowX)) scroller = scroller.parentElement
      if (!scroller && (rect.right > viewportWidth + 1 || rect.left < -1)) {
        findings.push({ check: 'offscreen', selector: describe(element), value: `${Math.round(rect.left)}..${Math.round(rect.right)}`, threshold: `0..${viewportWidth}` })
      }
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      if (y > 0 && y < window.innerHeight && x > 0 && x < viewportWidth) {
        const top = document.elementFromPoint(x, y)
        const chrome = top?.closest('.phonebar, .bottombar, .topnav')
        if (top && !chrome && top !== element && !element.contains(top) && !top.contains(element)) {
          findings.push({ check: 'covered', selector: describe(element), value: describe(top), threshold: 'on top' })
        }
      }
    }

    // Clipped text
    for (const element of textElements) {
      if (!visible(element)) continue
      const html = element as HTMLElement
      const style = getComputedStyle(html)
      if (style.webkitLineClamp && style.webkitLineClamp !== 'none') continue
      if (style.textOverflow === 'ellipsis') continue
      if (html.scrollWidth > html.clientWidth + 1 && style.overflowX !== 'visible' && style.overflowX !== 'auto') {
        findings.push({ check: 'clipped', selector: describe(element), value: `${html.scrollWidth}>${html.clientWidth}`, threshold: 'fits' })
      }
    }
    return findings
  }, [touch, width] as const)

const browser = await chromium.launch({ args: ['--mute-audio'] })
const report: Record<string, Finding[]> = {}
for (const viewport of viewports) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    isMobile: viewport.touch,
    hasTouch: viewport.touch,
    deviceScaleFactor: 1,
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => console.error(`pageerror ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') console.error(`console ${message.type()} ${message.text()}`)
  })
  for (const option of optionIds) {
    for (const screen of screenIds) {
      await page.goto(`${base}/#/${option}/${screen}`)
      await page.reload()
      await page.waitForLoadState('networkidle')
      if (option === 'f' && ['home', 'make', 'library', 'review'].includes(screen)) {
        await page.waitForFunction(() => document.documentElement.dataset.roomReady, undefined, { timeout: 5000 })
      }
      await page.evaluate(async () => {
        await document.fonts.ready
        window.scrollTo(0, 0)
      })
      const key = `${option}-${screen}-${viewport.name}`
      report[key] = await probe(page, viewport.touch, viewport.width)
      await page.screenshot({ path: `${outDir}${key}.png` })
      if (viewport.name === 'phone') await page.screenshot({ path: `${outDir}${key}-full.png`, fullPage: true })
    }
  }
  await context.close()
}
if (process.env.ALL_VIEWPORTS) {
  const forced = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', forcedColors: 'active', reducedMotion: 'reduce' })
  const forcedPage = await forced.newPage()
  for (const option of optionIds) {
    await forcedPage.goto(`${base}/#/${option}/home`)
    await forcedPage.reload()
    await forcedPage.waitForLoadState('networkidle')
    await forcedPage.screenshot({ path: `${outDir}${option}-home-forced.png` })
  }
  await forced.close()
}
await browser.close()
writeFileSync(`${outDir}probes.json`, JSON.stringify(report, null, 1))
const summary: Record<string, Record<string, number>> = {}
for (const [key, findings] of Object.entries(report)) {
  const option = key.split('-')[0] ?? '?'
  const viewportName = key.split('-').at(-1) ?? '?'
  for (const finding of findings) {
    const bucket = `${option}-${viewportName}`
    summary[bucket] ??= {}
    summary[bucket][finding.check] = (summary[bucket][finding.check] ?? 0) + 1
  }
}
console.log(JSON.stringify(summary, null, 1))
