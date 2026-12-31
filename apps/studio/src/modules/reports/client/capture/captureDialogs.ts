/**
 * Open dialogs as the reader sees them (docs/specs/012-reports/reports.md, The picture). The browser draws a modal dialog
 * above everything, with a backdrop under it; the copy of the page knows neither, so whatever stood higher in the page
 * covered the dialog. Each one rides a temporary attribute of the live element, which the copy turns into a place on top
 * and a shade around it. The live page is left exactly as it was.
 */

/** The temporary mark of an open modal dialog: its place among them, then the colour of its backdrop. */
export const CAPTURE_DIALOG_ATTRIBUTE = 'data-capture-dialog'

/** The copy stands alone in its picture, so nothing of the page is higher. */
const ON_TOP = 2_147_483_000

const isModal = (dialog: HTMLDialogElement): boolean => dialog.open && dialog.matches(':modal')

/** Marks each open modal dialog; returns the unmarking. */
export function markCaptureDialogs(
  document: Document,
  isShown: (dialog: HTMLDialogElement) => boolean = isModal,
): () => void {
  const open = [...document.querySelectorAll('dialog')].filter(isShown)
  for (const [place, dialog] of open.entries()) {
    const shade = getComputedStyle(dialog, '::backdrop').backgroundColor || 'transparent'
    dialog.setAttribute(CAPTURE_DIALOG_ATTRIBUTE, `${place} ${shade}`)
  }
  return () => {
    for (const dialog of open) dialog.removeAttribute(CAPTURE_DIALOG_ATTRIBUTE)
  }
}

/** Puts a marked dialog of the copy on top, with its shade, and drops the mark. */
export function applyCaptureDialog(copy: Node): void {
  if (!(copy instanceof HTMLElement)) return
  const mark = copy.getAttribute(CAPTURE_DIALOG_ATTRIBUTE)
  if (mark === null) return
  copy.removeAttribute(CAPTURE_DIALOG_ATTRIBUTE)
  const [place = '0', ...shade] = mark.split(' ')
  copy.style.zIndex = String(ON_TOP + Number(place))
  const own = copy.style.boxShadow
  const around = `0 0 0 200vmax ${shade.join(' ')}`
  copy.style.boxShadow = own && own !== 'none' ? `${own}, ${around}` : around
}
