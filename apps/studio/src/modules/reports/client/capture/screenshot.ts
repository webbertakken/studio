/**
 * The screenshot a reader chooses to attach to a bug report, encoded on the device
 * (docs/specs/012-reports/reports.md, The picture): scaled to at most 1,600 px on the longer
 * side, WebP (JPEG where WebP cannot be written) stepping the quality down until it fits 1 MB.
 */

import { memberOf } from '../../../../shared/kernel'
import {
  PICTURE_TYPES,
  type PictureType as ScreenshotContentType,
  REPORT_LIMITS,
} from '../../../../shared/reports/reportsApi'
import { readCanvases, withCanvasSnapshots } from './canvasSnapshots'
import { applyCaptureDialog, markCaptureDialogs } from './captureDialogs'
import { fetchCaptureImage, readAsDataUrl } from './captureImages'
import { applyCaptureShift, markCaptureShifts, viewportOf } from './captureLayout'
import { applyCaptureLines, markCaptureLines } from './captureLines'
import { applyCapturePseudoStyles, markCapturePseudoStyles } from './capturePseudoStyles'
import { applyCaptureRows, markCaptureRows } from './captureRows'
import { applyCaptureScrollbars, markCaptureScrollbars } from './captureScrollbars'
import {
  CAPTURE_SANDBOX_ATTRIBUTE,
  CAPTURE_SLICE_MS,
  captureStyleProperties,
  createCaptureSlicer,
  loadCaptureSandbox,
} from './captureSlicing'
import { embedStylePictures } from './captureStylePictures'
import { applyCaptureTextWidths } from './captureTextWidths'

export const SCREENSHOT_MAX_SIDE = 1600
/**
 * How long a capture waits for the page's pictures to load: a page under an open form has loaded
 * what is on screen, and a lazy picture below the fold never loads.
 */
const CAPTURE_MEDIA_WAIT_MS = 1000
/** `modern-screenshot`'s own timeout, for the picture fetches and the final draw. */
const CAPTURE_FETCH_TIMEOUT_MS = 30_000
/**
 * WebKit decodes the fonts embedded in the capture's SVG after it first draws it, so a single draw
 * shows each icon as its ligature name in a fallback face. `modern-screenshot` redraws the
 * picture once per embedded image, 100 ms apart, and not for fonts; the capture adds these redraws
 * on WebKit, half a second in all, before the picture is read.
 */
const WEBKIT_FONT_REDRAWS = 5

/** Safari's engine, on iOS and macOS alike: WebKit without Chrome's token (every iOS browser). */
const isWebKitOnly = (userAgent: string): boolean =>
  userAgent.includes('AppleWebKit') && !/Chrome|Chromium|Edg\//.test(userAgent)

const SCREENSHOT_QUALITY_STEPS: ReadonlyArray<number> = [0.85, 0.7, 0.55, 0.4]
const ENCODINGS: ReadonlyArray<ScreenshotContentType> = PICTURE_TYPES.filter(
  (type) => type !== 'image/png',
)

/** A screenshot ready to send and to preview. */
export type EncodedScreenshot = {
  readonly contentType: ScreenshotContentType
  /** Base64, no data-URL prefix. */
  readonly data: string
  readonly bytes: number
  /** A `data:` URL of the same bytes, for the preview. */
  readonly previewUrl: string
}

/** The part of a canvas the encoder uses. */
export type EncodableCanvas = Pick<HTMLCanvasElement, 'toBlob'>

export class ScreenshotTooLargeError extends Error {
  constructor() {
    super('The screenshot does not fit 1 MB at any quality')
    this.name = 'ScreenshotTooLargeError'
  }
}

/** The size to draw at: the longer side at most `SCREENSHOT_MAX_SIDE`, the aspect kept. */
export function scaledSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, SCREENSHOT_MAX_SIDE / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

const toBlob = (canvas: EncodableCanvas, type: string, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality))

/** The first encoding that fits, WebP first. A browser that cannot write a type answers PNG. */
export async function encodeCanvas(canvas: EncodableCanvas): Promise<Blob> {
  for (const type of ENCODINGS) {
    for (const quality of SCREENSHOT_QUALITY_STEPS) {
      const blob = await toBlob(canvas, type, quality)
      if (!blob || blob.type !== type) break
      if (blob.size <= REPORT_LIMITS.pictureBytes) return blob
    }
  }
  throw new ScreenshotTooLargeError()
}

/** The upload type of a blob `encodeCanvas` made: one of `ENCODINGS`, as it checked. */
function encodedType(blob: Blob): ScreenshotContentType {
  const type = memberOf(ENCODINGS, blob.type)
  if (type === null) throw new Error(`The canvas encoded ${blob.type}, which no upload takes`)
  return type
}

/** Draw `source` scaled into a fresh canvas and encode it. */
async function encodeScreenshot(
  source: CanvasImageSource,
  width: number,
  height: number,
): Promise<EncodedScreenshot> {
  const size = scaledSize(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D canvas context')
  context.drawImage(source, 0, 0, size.width, size.height)
  const blob = await encodeCanvas(canvas)
  const previewUrl = await readAsDataUrl(blob)
  return {
    contentType: encodedType(blob),
    data: previewUrl.slice(previewUrl.indexOf(',') + 1),
    bytes: blob.size,
    previewUrl,
  }
}

/** Marks the dialog of the report itself, so that its picture leaves it out. */
export const REPORT_FORM_ATTRIBUTE = 'data-report-form'

/**
 * Body children a reader never sees, which the capture would otherwise draw: the crawlers'
 * `<noscript>` site summary (the capture draws its markup as text), scripts and templates.
 */
const NEVER_SHOWN = 'noscript, script, template'

/**
 * A picture's rendition candidates. The capture inlines only the rendition its image shows, so the
 * copy draws the picture through that image alone; a candidate left in would be picked over it and
 * draw nothing.
 */
const PICTURE_CANDIDATES = 'picture > source'

/**
 * Left out of the capture: what a reader never sees, a picture's other renditions, the capture's
 * own sandbox, and the bug report's own dialog with its backdrop. Everything else on screen is
 * captured.
 */
function isLeftOutOfCapture(node: Node): boolean {
  if (!(node instanceof Element)) return false
  if (node.matches(NEVER_SHOWN)) return true
  if (node.matches(PICTURE_CANDIDATES)) return true
  if (node.hasAttribute(CAPTURE_SANDBOX_ATTRIBUTE)) return true
  return node.hasAttribute(REPORT_FORM_ATTRIBUTE)
}

/**
 * The screen as the reader sees it: the page and any dialog open over it (dialogs are portalled to
 * `document.body`), without the bug report's own dialog. The picture is the viewport, at its own
 * proportions and where the reader scrolled to (`captureLayout`), list bullets and placeholders in their own colours
 * (`capturePseudoStyles`), letters at their width on screen (`captureTextWidths`), one-line text on one line
 * (`captureLines`), a wrapping row that shows on one row on one row (`captureRows`), the scrollbars that
 * show and no other (`captureScrollbars`), pictures at the rendition they show (`PICTURE_CANDIDATES`),
 * scaled to at most `SCREENSHOT_MAX_SIDE`. 3D scenes are read as they were drawn
 * (`readCanvases`), never as the blank buffer a WebGL canvas holds between frames. The copy carries standard
 * properties only and runs in slices with the main thread handed back between them, so the reader
 * keeps typing while it runs (`captureSlicing`).
 */
export async function captureScreen(root: HTMLElement): Promise<EncodedScreenshot> {
  const { createContext, domToCanvas } = await import('modern-screenshot')
  // The copy embeds the page's fonts; one still loading would be left out (an icon as its name).
  await document.fonts.ready
  const { width, height } = viewportOf(document.documentElement, globalThis)
  const sandbox = await loadCaptureSandbox(document)
  const snapshots = readCanvases(root)
  const clearShifts = markCaptureShifts(document)
  const clearPseudoStyles = markCapturePseudoStyles(document)
  const clearLines = markCaptureLines(document)
  const clearRows = markCaptureRows(document)
  const clearScrollbars = markCaptureScrollbars(document)
  const clearDialogs = markCaptureDialogs(document)
  const slice = createCaptureSlicer(CAPTURE_SLICE_MS)
  try {
    const context = await createContext(root, {
      autoDestruct: true,
      timeout: CAPTURE_MEDIA_WAIT_MS,
      width,
      height,
      scale: Math.min(
        globalThis.devicePixelRatio || 1,
        SCREENSHOT_MAX_SIDE / Math.max(width, height),
      ),
      backgroundColor: getComputedStyle(document.body).backgroundColor,
      filter: (node) => !isLeftOutOfCapture(node),
      features: { restoreScrollPosition: true },
      fetchFn: (url) => fetchCaptureImage(url),
      includeStyleProperties: captureStyleProperties(getComputedStyle(document.documentElement)),
      onCloneEachNode: (copy) => {
        applyCaptureShift(copy)
        applyCaptureDialog(copy)
        return slice()
      },
      onCloneNode: (copy) => {
        applyCapturePseudoStyles(copy)
        applyCaptureLines(copy)
        applyCaptureRows(copy)
        applyCaptureScrollbars(copy)
        applyCaptureTextWidths(copy, globalThis.devicePixelRatio)
      },
      onCreateForeignObjectSvg: (image) => embedStylePictures(image),
      // The copied body would take the browser's default 8 px margin and shift the picture.
      style: { margin: '0' },
    })
    context.sandbox = sandbox
    context.timeout = CAPTURE_FETCH_TIMEOUT_MS
    if (isWebKitOnly(navigator.userAgent)) context.drawImageCount = WEBKIT_FONT_REDRAWS
    const canvas = await withCanvasSnapshots(snapshots, () => domToCanvas(context))
    return await encodeScreenshot(canvas, canvas.width, canvas.height)
  } finally {
    sandbox.remove()
    clearShifts()
    clearPseudoStyles()
    clearLines()
    clearRows()
    clearScrollbars()
    clearDialogs()
  }
}

/** An image file the reader chose. */
export async function screenshotFromFile(file: Blob): Promise<EncodedScreenshot> {
  const bitmap = await createImageBitmap(file)
  try {
    return await encodeScreenshot(bitmap, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}
