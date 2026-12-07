// Captures reference products at 1440 × 900, dark, for the critique bar.
import { chromium } from 'playwright'
const targets = (process.argv[2] ?? 'krea=https://www.krea.ai/,raycast=https://www.raycast.com/,cosmos=https://www.cosmos.so/,te=https://teenage.engineering/').split(',')
const browser = await chromium.launch({ args: ['--mute-audio'] })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })).newPage()
for (const target of targets) {
  const [name, url] = target.split('=') as [string, string]
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForTimeout(6000)
    await page.screenshot({ path: `captures/ref-${name}.png` })
    console.log(name, 'ok')
  } catch (error) {
    console.log(name, 'failed', String(error).slice(0, 100))
  }
}
await browser.close()
