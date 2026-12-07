import { chromium } from 'playwright'
const browser = await chromium.launch({ args: ['--mute-audio'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
const page = await context.newPage()
for (const [name, url] of [['linear', 'https://linear.app/'], ['midjourney', 'https://www.midjourney.com/explore']]) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForTimeout(5000)
    await page.screenshot({ path: `captures/ref-${name}.png` })
    const metrics = await page.evaluate(() => {
      const sizes = new Map<string, number>()
      for (const element of document.querySelectorAll('body *')) {
        if (!(element as HTMLElement).innerText?.trim() || element.children.length) continue
        const size = getComputedStyle(element).fontSize
        sizes.set(size, (sizes.get(size) ?? 0) + 1)
      }
      return { font: getComputedStyle(document.body).fontFamily.slice(0, 60), bg: getComputedStyle(document.body).backgroundColor, sizes: [...sizes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6) }
    })
    console.log(name, JSON.stringify(metrics))
  } catch (error) { console.log(name, 'failed', String(error).slice(0, 120)) }
}
await browser.close()
