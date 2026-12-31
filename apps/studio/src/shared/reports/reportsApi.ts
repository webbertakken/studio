import { z } from 'zod'
import { isVersion } from './version'

/**
 * What the reports' routes take and answer (docs/specs/012-reports/reports.md). The bounds are those that Reflex holds a
 * report to, so what is taken here is never refused there.
 */

export const REPORT_KINDS = ['bug', 'idea'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

export const REPORT_LIMITS = {
  title: 200,
  details: 5000,
  page: 1000,
  /** Rows that a page may tell; the studio adds its own to them, and Reflex takes forty. */
  rows: 36,
  rowName: 40,
  rowValue: 500,
  errors: 20,
  said: 1000,
  pictureBytes: 1024 * 1024,
  words: 2000,
} as const

/** A picture of 1 MB in base64, with all the words that may go along. */
export const REPORT_BODY_BYTES = 1_900_000

export const PICTURE_TYPES = ['image/webp', 'image/jpeg', 'image/png'] as const
export type PictureType = (typeof PICTURE_TYPES)[number]
export const PICTURE_SOURCES = ['captured', 'uploaded'] as const
export type PictureSource = (typeof PICTURE_SOURCES)[number]

const PICTURE_DATA = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/
const LONGEST_PICTURE = Math.ceil(REPORT_LIMITS.pictureBytes / 3) * 4 + 32

const row = z.tuple([
  z.string().min(1).max(REPORT_LIMITS.rowName),
  z.string().max(REPORT_LIMITS.rowValue),
])
export type ReportRow = z.infer<typeof row>

const errorSaid = z.strictObject({
  at: z.iso.datetime(),
  said: z.string().max(REPORT_LIMITS.said),
})
export type ErrorSaid = z.infer<typeof errorSaid>

export const newReport = z.strictObject({
  /** Made where the report is written, so that one that is sent twice is there once. */
  id: z.string().regex(/^[\w-]{8,64}$/),
  kind: z.enum(REPORT_KINDS),
  title: z.string().trim().min(1).max(REPORT_LIMITS.title),
  details: z.string().max(REPORT_LIMITS.details).nullable().default(null),
  /** The release of the page that it was written on; without one it is the studio's own. */
  version: z.string().refine(isVersion, 'has to be a number like 1.0.4 or a commit').optional(),
  page: z.string().max(REPORT_LIMITS.page).nullable().default(null),
  context: z.array(row).max(REPORT_LIMITS.rows).default([]),
  errors: z.array(errorSaid).max(REPORT_LIMITS.errors).default([]),
  picture: z
    .strictObject({
      data: z.string().max(LONGEST_PICTURE).regex(PICTURE_DATA),
      source: z.enum(PICTURE_SOURCES),
    })
    .nullable()
    .default(null),
})
export type NewReport = z.infer<typeof newReport>

/** What a caller writes: what may be left out is left out. */
export type ReportSent = z.input<typeof newReport>

export const reportTaken = z.object({ id: z.string() })

const answer = z.object({
  by: z.string(),
  words: z.string(),
  at: z.string(),
  hasPicture: z.boolean(),
})
export type Answer = z.infer<typeof answer>

const stars = z.object({
  given: z.number().int().min(1).max(5),
  words: z.string().nullable(),
  at: z.string(),
})

/** How a report stands with Reflex. */
const STANDS = ['received', 'looking', 'done', 'declined', 'back'] as const

const told = z.object({
  number: z.number().int(),
  id: z.string(),
  kind: z.enum(REPORT_KINDS),
  title: z.string(),
  details: z.string().nullable(),
  at: z.string(),
  stands: z.enum(STANDS),
  changed: z.string(),
  hasPicture: z.boolean(),
  answers: z.array(answer),
  stars: stars.nullable(),
  points: z.number().int(),
})

const points = z.object({ all: z.number(), bug: z.number(), idea: z.number() })
export type Points = z.infer<typeof points>

/** What Reflex answers of one reporter. */
export const reportsTold = z.object({ points, reports: z.array(told) })
export type ReportsTold = z.infer<typeof reportsTold>

/** A report as its reporter sees it: one that only the studio has yet is `saved`, and has no number. */
const seen = told.extend({
  number: z.number().int().nullable(),
  stands: z.enum(['saved', ...STANDS]),
  /** Whether it has an answer that its reporter did not read yet. */
  isNew: z.boolean(),
})
export type SeenReport = z.infer<typeof seen>
export type Stands = SeenReport['stands']

export const seenReports = z.object({
  /** False when only what waits in the studio could be read. */
  isWhole: z.boolean(),
  points,
  reports: z.array(seen),
  /** The moment that was read as of: what the reader says they read. */
  asOf: z.string(),
})
export type SeenReports = z.infer<typeof seenReports>

export const newsOfReports = z.object({ news: z.number().int() })

export const readUntil = z.strictObject({ asOf: z.iso.datetime() })

/** From this many stars on an answer did what it had to, and nobody is asked what is missing. */
export const STARS_THAT_SETTLE = 4

export const starsGiven = z.strictObject({
  given: z.number().int().min(1).max(5),
  words: z.string().trim().max(REPORT_LIMITS.words).nullable().default(null),
})
export type StarsGiven = z.infer<typeof starsGiven>
