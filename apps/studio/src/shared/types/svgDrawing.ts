/**
 * SVG runs' contract (docs/specs/015-studio/playground.md, "SVG"): the `svg` task's temperature and the passive
 * drawing a worker must answer with (studio-access.md, "Upload hardening"). The route that queues a run, the
 * `/complete` upload that stores its drawing and the CLI all read through these, so they never drift; the worker
 * holds the same rules (studio-worker `src/svg.rs`).
 */
import { Codec, fail, ok, type Decoder, type Result } from '../kernel'

/** The registry model SVG runs take when none is named (seeded by migration 0089). */
export const SVG_MODEL_ID = 'unlimited-svg'

/** The extension a drawing uploads with; stored as `application/octet-stream`, never rendered from R2. */
export const SVG_EXTENSION = 'svg'

/**
 * A run's sampling temperature: 0 (greedy, the default) for flat art and diagrams, 0.5 to 0.8 for photos
 * (upstream's advice). Safe range 0 to 2; the worker caps it at 1 too (`MAX_SVG_TEMPERATURE`).
 */
const MAX_TEMPERATURE = 1

const temperature: Decoder<number> = Codec.parsed(
  (value) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_TEMPERATURE
      ? value
      : null,
  `a temperature from 0 to ${MAX_TEMPERATURE}`,
)

export const SvgTemperature = {
  max: MAX_TEMPERATURE,
  /** A task's or a body's temperature: absent is greedy (0). */
  decode: (value: unknown): Result<number, { readonly message: string }> =>
    value === undefined ? ok(0) : temperature(value),
  /** A form field's temperature: missing or empty is greedy (0). */
  fromField: (value: string | null): Result<number, { readonly message: string }> => {
    if (value === null || value.trim() === '') return ok(0)
    const parsed = Number(value)
    return Number.isNaN(parsed)
      ? fail({ message: `a temperature from 0 to ${MAX_TEMPERATURE}` })
      : temperature(parsed)
  },
} as const

/** Optional temperature on an `svg` task, as the worker decoder reads it. */
export const optionalSvgTemperature = Codec.optional(temperature)

const ACTIVE_ELEMENTS: ReadonlyArray<readonly [string, string]> = [
  ['<script', 'a script element'],
  ['<foreignobject', 'a foreignObject element'],
  ['javascript:', 'a javascript: URL'],
]
/** An attribute named `on<letters>` being set: `onload=`, `onClick =`. */
const EVENT_HANDLER = /\son[a-z]+\s*=/
/** An `href` (or `xlink:href`) whose value is not a `#fragment` of the file itself. */
const OUTSIDE_REFERENCE = /href\s*=\s*(?:"(?!#)|'(?!#)|(?!["'#]))/
const XML_DECLARATION = /^<\?xml[\s\S]*?\?>\s*/
const SVG_ROOT = /^<svg[\s/>]/

export const SvgDrawing = {
  /** Why a drawing may not be stored, or null when it is one passive `<svg>` element. */
  refusal: (text: string): string | null => {
    const body = text.trim().replace(XML_DECLARATION, '')
    if (!SVG_ROOT.test(body) || !body.endsWith('</svg>')) return 'not one <svg> root'
    const lower = body.toLowerCase()
    const element = ACTIVE_ELEMENTS.find(([marker]) => lower.includes(marker))
    if (element) return `holds ${element[1]}`
    if (EVENT_HANDLER.test(lower)) return 'holds an event handler attribute'
    if (OUTSIDE_REFERENCE.test(lower)) return 'holds a reference outside the file'
    return null
  },
} as const
