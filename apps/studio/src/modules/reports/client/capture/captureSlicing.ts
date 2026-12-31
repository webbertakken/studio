/**
 * A screen capture that never holds up typing (docs/specs/012-reports/reports.md, The picture,
 *): the copy of the page runs in short slices with the main thread handed back between them,
 * and it copies only what the picture needs.
 */

/** Half a 60 Hz frame: a keystroke during a capture echoes in the next frame. */
export const CAPTURE_SLICE_MS = 8

type Scheduler = { readonly yield: () => Promise<void> }

/**
 * Let the browser handle input and paint, then resume: `scheduler.yield()` where the browser has it
 * (the continuation runs before other queued tasks), otherwise a fresh task through a message
 * channel (no 4 ms timer clamp).
 */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: Scheduler }).scheduler
  if (typeof scheduler?.yield === 'function') return scheduler.yield()
  return new Promise((resume) => {
    const channel = new MessageChannel()
    channel.port1.addEventListener('message', () => {
      channel.port1.close()
      resume()
    })
    channel.port1.start()
    channel.port2.postMessage(null)
  })
}

/**
 * Called once per copied node: nothing while the current slice lasts, then a promise that hands
 * the main thread back once it has run `budgetMs`. The copy awaits it, so input runs in between.
 */
export function createCaptureSlicer(
  budgetMs: number,
  handBack: () => Promise<void> = yieldToMain,
  now: () => number = () => performance.now(),
): () => Promise<void> | undefined {
  let sliceStart = now()
  const startAnew = async () => {
    await handBack()
    sliceStart = now()
  }
  return () => {
    if (now() - sliceStart < budgetMs) return undefined
    return startAnew()
  }
}

/**
 * The properties a copied element carries: every standard one, never a custom property. The theme's
 * tokens (`--color-*`, `--tw-*`) are already resolved into the standard properties, and copying
 * them onto every element made the capture's picture source about three times larger.
 */
export function captureStyleProperties(computed: Iterable<string>): string[] {
  return Array.from(computed).filter((name) => !name.startsWith('--'))
}

/** Marks the capture's sandbox, so the picture leaves it out. */
export const CAPTURE_SANDBOX_ATTRIBUTE = 'data-capture-sandbox'

/** A blank frame loads in a few milliseconds; past this the capture fails instead of hanging. */
const CAPTURE_SANDBOX_TIMEOUT_MS = 5000

/**
 * The hidden frame the copy reads each element's default styles from, loaded before the copy
 * starts. `modern-screenshot` makes its own lazily and sets its `srcdoc` after attaching it, which
 * swaps the frame's document on a later task; a copy that hands the main thread back would meet
 * that document half-built (no `body`), so the capture brings one that has finished loading.
 */
export function loadCaptureSandbox(
  document: Document,
  timeoutMs: number = CAPTURE_SANDBOX_TIMEOUT_MS,
): Promise<HTMLIFrameElement> {
  const sandbox = document.createElement('iframe')
  sandbox.setAttribute(CAPTURE_SANDBOX_ATTRIBUTE, '')
  sandbox.width = '0'
  sandbox.height = '0'
  sandbox.style.visibility = 'hidden'
  sandbox.style.position = 'fixed'
  return new Promise((resolve, reject) => {
    const giveUp = setTimeout(() => {
      sandbox.remove()
      reject(new Error('The capture sandbox did not load'))
    }, timeoutMs)
    sandbox.addEventListener(
      'load',
      () => {
        clearTimeout(giveUp)
        resolve(sandbox)
      },
      { once: true },
    )
    sandbox.srcdoc = '<!DOCTYPE html><meta charset="UTF-8"><title></title><body>'
    document.body.appendChild(sandbox)
  })
}
