/**
 * What goes along with a report by itself, so that it can be acted on without asking back (docs/specs/012-reports/reports.md,
 * What goes along). All of it is shown before it is sent.
 */
import { thingsInView } from '../../../client/inView'
import { tellableAddress, withoutSecrets } from '../../../client/withoutSecrets'
import { REPORT_LIMITS, type ReportRow } from '../../../shared/reports/reportsApi'
import { isVersion } from '../../../shared/reports/version'
import { REPORT_FORM_ATTRIBUTE } from './capture/screenshot'

export type Facts = {
  readonly version: string | undefined
  readonly page: string
  readonly context: readonly ReportRow[]
}

/** On the button to report a dialog: what that dialog is (ReportEntry.tsx). */
export const DIALOG_ATTRIBUTE = 'data-dialog'

/** The places that hold a game: the part after them is its random id, never its name. */
const GAME = /^\/(?:audition|games)\/(?!feedback$|access$)([^/]+)$/

const BROWSERS: readonly (readonly [string, RegExp])[] = [
  ['Edge', /Edg(?:A|iOS)?\/(\d+)/],
  ['Opera', /OPR\/(\d+)/],
  ['Samsung Internet', /SamsungBrowser\/(\d+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
  ['Safari', /Version\/(\d+(?:\.\d+)?).*Safari/],
]

const SYSTEMS: readonly (readonly [string, RegExp])[] = [
  ['Android', /Android/],
  ['iOS', /iPhone|iPod/],
  ['iPadOS', /iPad/],
  ['Windows', /Windows/],
  ['ChromeOS', /CrOS/],
  ['macOS', /Mac OS X/],
  ['Linux', /Linux/],
]

/** `Chrome 153 on Android`; the whole of what the browser says of itself goes along beside it. */
export const browserInWords = (agent: string): string => {
  const browser = BROWSERS.flatMap(([name, version]) => {
    const found = version.exec(agent)?.[1]
    return found === undefined ? [] : [`${name} ${found}`]
  })[0]
  const system = SYSTEMS.find(([, named]) => named.test(agent))?.[0]
  return `${browser ?? 'Unknown browser'} on ${system ?? 'an unknown system'}`
}

/**
 * The dialog that is open, the one on top, by the name that it gives itself for a report. Its heading is told nowhere: that can
 * be a prompt that somebody typed, or the name of something private.
 */
const openDialog = (page: Document): string | undefined => {
  const dialog = [...page.querySelectorAll('dialog[open]')]
    .filter((one) => !one.hasAttribute(REPORT_FORM_ATTRIBUTE))
    .at(-1)
  if (!dialog) return undefined
  return (
    dialog.querySelector(`[${DIALOG_ATTRIBUTE}]`)?.getAttribute(DIALOG_ATTRIBUTE) ??
    'one without a name'
  )
}

const openTab = (page: Document): string | undefined =>
  page.querySelector('[role="tab"][aria-selected="true"]')?.firstChild?.textContent?.trim()

const SHOWN_AS = {
  fullscreen: 'the whole screen',
  standalone: 'an installed app',
  'minimal-ui': 'an installed app with a bar',
} as const

const shownAs = (view: Window): string =>
  Object.entries(SHOWN_AS).find(
    ([mode]) => view.matchMedia(`(display-mode: ${mode})`).matches,
  )?.[1] ?? 'a tab of the browser'

const pointerOf = (view: Window): string => {
  const has = (query: string) => view.matchMedia(query).matches
  const main = has('(pointer: coarse)') ? 'touch' : has('(pointer: fine)') ? 'mouse' : 'none'
  const touches = view.navigator.maxTouchPoints
  return main === 'mouse' && touches > 0 ? 'mouse, with a touch screen' : main
}

const connectionOf = ({ navigator }: Window): string => {
  const kind =
    'connection' in navigator &&
    typeof navigator.connection === 'object' &&
    navigator.connection !== null &&
    'effectiveType' in navigator.connection
      ? navigator.connection.effectiveType
      : undefined
  const isOnline = navigator.onLine ? 'online' : 'offline'
  return typeof kind === 'string' ? `${isOnline}, ${kind}` : isOnline
}

/** What a reader asked their system for, when it changes how a page is drawn. */
const wishesOf = (view: Window): string | undefined => {
  const wishes = [
    ['(prefers-reduced-motion: reduce)', 'less motion'],
    ['(prefers-contrast: more)', 'more contrast'],
    ['(forced-colors: active)', 'colours of their own'],
  ].flatMap(([query = '', name = '']) => (view.matchMedia(query).matches ? [name] : []))
  return wishes.length > 0 ? wishes.join(', ') : undefined
}

const minutesOpen = (view: Window): string => {
  const minutes = Math.round(view.performance.now() / 60_000)
  return minutes < 1 ? 'less than a minute' : `${minutes} min`
}

/** Everything a report says of the page and the machine, as it is now. */
export const collectFacts = (view: Window = window): Facts => {
  const { document: page, location, navigator, screen } = view
  const search = new URLSearchParams(location.search)
  const release = page.querySelector('meta[name="studio-release"]')?.getAttribute('content') ?? ''
  const game = GAME.exec(location.pathname)?.[1]
  const { orientation } = screen
  const rows: readonly (readonly [string, string | null | undefined])[] = [
    ['Dialog', openDialog(page)],
    ['Game', game ?? search.get('game')],
    ['Tab', openTab(page)],
    ...[...thingsInView(page)].map(([kind, ids]) =>
      ids.length === 1
        ? ([kind, ids[0]] as const)
        : ([`${kind}s in view`, ids.join(', ')] as const),
    ),
    ['Browser', browserInWords(navigator.userAgent)],
    ['User agent', navigator.userAgent],
    [
      'Viewport',
      `${view.innerWidth} x ${view.innerHeight} @ ${Math.round(view.devicePixelRatio * 100) / 100}x`,
    ],
    // Safari knew no orientation for years.
    ['Orientation', (orientation as ScreenOrientation | undefined)?.type],
    ['Pointer', pointerOf(view)],
    ['Shown as', shownAs(view)],
    ['Connection', connectionOf(view)],
    ['Language', navigator.language],
    ['Asked of the system', wishesOf(view)],
    ['Open for', minutesOpen(view)],
  ]
  return {
    version: isVersion(release) ? release : undefined,
    page: tellableAddress(location.href, location.origin).slice(0, REPORT_LIMITS.page),
    context: rows.flatMap(([name, value]): ReportRow[] =>
      value ? [[name, withoutSecrets(value).slice(0, REPORT_LIMITS.rowValue)]] : [],
    ),
  }
}
