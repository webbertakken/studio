// Page probes (visual-language.md, Accessibility), from the prototype's capture harness: text
// contrast measured on the painted colours (a canvas resolves OKLCH), a 12 px type floor, 44 px
// targets on touch and 24 px with a pointer, covered and off-screen targets, clipped text, and
// sideways scroll measured against the configured width; and that the page says which one it is, by one level-one
// heading a screen reader finds and a tab named after it.
import type { Page } from '@playwright/test'

export type Finding = { check: string; element: string; value: string; threshold: string }

export const probePage = (page: Page, touch: boolean, width: number): Promise<Finding[]> =>
  page.evaluate(
    ([isTouch, viewportWidth]) => {
      type Rgba = { r: number; g: number; b: number; a: number }
      const findings: Finding[] = []
      const describe = (element: Element) => {
        const text = (element.textContent ?? '').trim().replaceAll(/\s+/gu, ' ').slice(0, 40)
        const classes = element.getAttribute('class')?.split(' ').slice(0, 2).join('.') ?? ''
        return `${element.tagName.toLowerCase()}${classes ? `.${classes}` : ''} "${text}"`
      }
      const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const parse = (input: string): Rgba | null => {
        if (input === 'transparent' || input === 'rgba(0, 0, 0, 0)')
          return { r: 0, g: 0, b: 0, a: 0 }
        if (!paint) return null
        paint.clearRect(0, 0, 1, 1)
        paint.fillStyle = input
        paint.fillRect(0, 0, 1, 1)
        const [r = 0, g = 0, b = 0, alpha = 0] = paint.getImageData(0, 0, 1, 1).data
        return { r, g, b, a: alpha / 255 }
      }
      const luminance = ({ r, g, b }: Rgba) => {
        const channel = (value: number) => {
          const scaled = value / 255
          return scaled <= 0.040_45 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
        }
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
      }
      const backgroundOf = (element: Element): Rgba => {
        for (let current: Element | null = element; current; current = current.parentElement) {
          const colour = parse(getComputedStyle(current).backgroundColor)
          if (colour && colour.a > 0.5) return colour
        }
        return (
          parse(getComputedStyle(document.documentElement).backgroundColor) ?? {
            r: 0,
            g: 0,
            b: 0,
            a: 1,
          }
        )
      }
      const opacityOf = (element: Element) => {
        let opacity = 1
        for (let current: Element | null = element; current; current = current.parentElement) {
          opacity *= Number(getComputedStyle(current).opacity)
        }
        return opacity
      }
      const visible = (element: Element) => {
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        const hiddenInDetails =
          element.closest('details:not([open])') && !element.closest('summary')
        return (
          opacityOf(element) > 0.05 &&
          !hiddenInDetails &&
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility !== 'hidden' &&
          style.display !== 'none' &&
          !element.closest('.visually-hidden')
        )
      }

      const overflow =
        Math.max(document.documentElement.scrollWidth, window.innerWidth) - viewportWidth
      if (overflow > 0)
        findings.push({
          check: 'h-scroll',
          element: 'document',
          value: `${overflow}px`,
          threshold: '0',
        })

      const headings = [...document.querySelectorAll('h1')].filter(
        (heading) => heading.getClientRects().length > 0,
      )
      if (headings.length !== 1)
        findings.push({
          check: 'page-heading',
          element: headings.map(describe).join(', '),
          value: String(headings.length),
          threshold: '1',
        })
      if (!/^\S.* · Studio$/u.test(document.title))
        findings.push({
          check: 'tab-name',
          element: 'title',
          value: document.title,
          threshold: '<page> · Studio',
        })

      const textElements = new Set<Element>()
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (node.textContent?.trim() && node.parentElement) textElements.add(node.parentElement)
      }
      for (const element of textElements) {
        if (!visible(element)) continue
        const style = getComputedStyle(element)
        const size = Number.parseFloat(style.fontSize)
        if (size < 12)
          findings.push({
            check: 'font-size',
            element: describe(element),
            value: `${size}px`,
            threshold: '12px',
          })
        const foreground = parse(style.color)
        if (!foreground) continue
        const background = backgroundOf(element)
        const opacity = opacityOf(element) * foreground.a
        const effective = {
          r: foreground.r * opacity + background.r * (1 - opacity),
          g: foreground.g * opacity + background.g * (1 - opacity),
          b: foreground.b * opacity + background.b * (1 - opacity),
          a: 1,
        }
        const [light = 0, dark = 0] = [luminance(effective), luminance(background)].toSorted(
          (left, right) => right - left,
        )
        const ratio = (light + 0.05) / (dark + 0.05)
        const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
        const needed = large ? 3 : 4.5
        const disabled = element.closest('button:disabled, [aria-disabled="true"]')
        if (ratio < needed && !disabled) {
          findings.push({
            check: 'contrast',
            element: describe(element),
            value: ratio.toFixed(2),
            threshold: String(needed),
          })
        }
      }

      /** Whether a part of the page that scrolls by itself has it past its edge for now: a scroll brings it, and nothing covers it. */
      const isScrolledAway = (element: Element, y: number): boolean => {
        for (let part = element.parentElement; part; part = part.parentElement) {
          if (!/auto|scroll/.test(getComputedStyle(part).overflowY)) continue
          const { top, bottom } = part.getBoundingClientRect()
          if (part.scrollHeight > part.clientHeight && (y < top || y > bottom)) return true
        }
        return false
      }

      const minimum = isTouch ? 44 : 24
      for (const element of document.querySelectorAll(
        'a[href], button, input, select, textarea, summary',
      )) {
        if (!visible(element) || !(element instanceof HTMLElement)) continue
        const inSentence = element.tagName === 'A' && element.closest('p')
        if (!inSentence && (element.offsetWidth < minimum || element.offsetHeight < minimum)) {
          findings.push({
            check: 'target',
            element: describe(element),
            value: `${element.offsetWidth}×${element.offsetHeight}`,
            threshold: String(minimum),
          })
        }
        const rect = element.getBoundingClientRect()
        if (rect.right > viewportWidth + 1 || rect.left < -1) {
          findings.push({
            check: 'offscreen',
            element: describe(element),
            value: `${Math.round(rect.left)}..${Math.round(rect.right)}`,
            threshold: `0..${viewportWidth}`,
          })
        }
        const x = rect.left + rect.width / 2
        const y = rect.top + rect.height / 2
        if (y > 0 && y < window.innerHeight && x > 0 && x < viewportWidth) {
          const top = document.elementFromPoint(x, y)
          const chrome = top?.closest('.phone-bar, .bottom-bar, .now-playing, .search-menu-panel')
          // Behind an open modal dialog nothing can be reached or focused, so nothing there is a covered target.
          const behindDialog = document.querySelector('dialog:modal')?.contains(element) === false
          if (
            top &&
            !chrome &&
            !behindDialog &&
            !isScrolledAway(element, y) &&
            top !== element &&
            !element.contains(top) &&
            !top.contains(element)
          ) {
            findings.push({
              check: 'covered',
              element: describe(element),
              value: describe(top),
              threshold: 'on top',
            })
          }
        }
      }

      for (const element of textElements) {
        if (!visible(element) || !(element instanceof HTMLElement)) continue
        const style = getComputedStyle(element)
        if (style.textOverflow === 'ellipsis') continue
        if (
          element.scrollWidth > element.clientWidth + 1 &&
          !['visible', 'auto'].includes(style.overflowX)
        ) {
          findings.push({
            check: 'clipped',
            element: describe(element),
            value: `${element.scrollWidth}>${element.clientWidth}`,
            threshold: 'fits',
          })
        }
      }
      return findings
    },
    [touch, width] as const,
  )
