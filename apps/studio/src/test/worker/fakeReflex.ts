import { z } from 'zod'
import { bytesFromBase64 } from '../../shared/kernel'
import { isVersion } from '../../shared/reports/version'

/**
 * Reflex as the studio meets it (docs/specs/012-reports/reports.md, Reflex): its contract for reports, kept in memory. Tests
 * put it in the place of `fetch`, and scripts/fake-reflex.ts serves it to a studio in development.
 */

const text = (from: number, most: number) => z.string().min(from).max(most)
const orNull = <Schema extends z.ZodType>(schema: Schema) => schema.nullable().default(null)

const PICTURE = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/
const pictureTold = z.string().regex(PICTURE)

const reportTold = z.strictObject({
  id: z.string().regex(/^[\w-]{8,64}$/),
  kind: z.enum(['bug', 'idea']),
  title: text(1, 200).regex(/\S/),
  details: orNull(text(0, 5000)),
  reporter: z.strictObject({
    id: text(1, 128),
    name: text(1, 100),
    kind: z.enum(['account', 'guest', 'anonymous']),
  }),
  version: orNull(text(0, 64)),
  page: orNull(text(0, 1000)),
  context: z
    .array(z.tuple([text(1, 40), text(0, 500)]))
    .max(40)
    .default([]),
  errors: z
    .array(z.strictObject({ at: z.iso.datetime(), said: text(0, 1000) }))
    .max(20)
    .default([]),
  picture: orNull(z.strictObject({ data: pictureTold, source: z.enum(['captured', 'uploaded']) })),
})
export type ReportTold = z.infer<typeof reportTold>

export const answerTold = z.strictObject({
  words: text(1, 2000),
  /** The version that holds it, or null when it is declined. */
  version: z.string().nullable(),
  points: z.number().int().min(0).max(3).default(1),
  picture: orNull(pictureTold),
})
export type AnswerTold = z.input<typeof answerTold>

const starsTold = z.strictObject({
  of: text(1, 128),
  given: z.number().int().min(1).max(5),
  words: orNull(text(0, 2000)),
})

type Kept = {
  readonly number: number
  readonly told: ReportTold
  readonly at: Date
  changed: Date
  isTaken: boolean
  readonly answers: (z.infer<typeof answerTold> & { out: Date | null })[]
  stars: { given: number; words: string | null; at: Date } | null
}

const say = (status: number, words: string) => new Response(words, { status })
const missing = () => say(404, 'There is nothing here.')

const pictureOf = (data: string | null | undefined): Response => {
  const found = PICTURE.exec(data ?? '')
  if (!found) return missing()
  return new Response(bytesFromBase64(found[2] ?? ''), {
    headers: { 'content-type': found[1] ?? '' },
  })
}

const read = (one: Kept) => one.answers.filter(({ out }) => out !== null)

const standsOf = (one: Kept): string => {
  const last = read(one).at(-1)
  if (one.stars && one.stars.given <= 2 && one.stars.words) return 'back'
  if (last) return last.version === null ? 'declined' : 'done'
  return one.isTaken || one.answers.length > 0 ? 'looking' : 'received'
}

const pointsOf = (one: Kept): number =>
  standsOf(one) === 'done' ? (read(one).at(-1)?.points ?? 0) : 0

const seen = (one: Kept) => ({
  number: one.number,
  id: one.told.id,
  kind: one.told.kind,
  title: one.told.title,
  details: one.told.details,
  at: one.at.toISOString(),
  stands: standsOf(one),
  changed: one.changed.toISOString(),
  hasPicture: one.told.picture !== null,
  answers: read(one).map(({ words, picture, out }) => ({
    by: 'Studio',
    words,
    at: out?.toISOString(),
    hasPicture: picture !== null,
  })),
  stars: one.stars && { ...one.stars, at: one.stars.at.toISOString() },
  points: pointsOf(one),
})

export const createFakeReflex = ({
  project,
  key,
  now = () => new Date(),
}: {
  /** Its address, such as https://reflex.test/takken/studio. */
  readonly project: string
  readonly key: string
  readonly now?: () => Date
}) => {
  const versions = new Set<string>()
  let kept: Kept[] = []
  let last = 0
  /** What it answers to everything while it is away or full. */
  let refusal: (() => Response | Promise<Response>) | null = null

  const release = () => {
    for (const one of kept)
      for (const answer of one.answers) {
        if (answer.out !== null || (answer.version && !versions.has(answer.version))) continue
        answer.out = now()
        one.changed = now()
      }
  }

  const take = async (request: Request): Promise<Response> => {
    const parsed = reportTold.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return say(400, z.prettifyError(parsed.error))
    const there = kept.find(({ told }) => told.id === parsed.data.id)
    if (there) return Response.json({ number: there.number })
    const at = now()
    last += 1
    kept.unshift({
      number: last,
      told: parsed.data,
      at,
      changed: at,
      isTaken: false,
      answers: [],
      stars: null,
    })
    if (parsed.data.version) versions.add(parsed.data.version)
    release()
    return Response.json({ number: last }, { status: 201 })
  }

  const hear = async (request: Request): Promise<Response> => {
    const told = await request.json<{ version?: string }>()
    if (!told.version || !isVersion(told.version)) return say(400, 'version is none')
    versions.add(told.version)
    release()
    return new Response(null, { status: 204 })
  }

  const ofReporter = (of: string) => {
    const reports = kept.filter(({ told }) => told.reporter.id === of).map(seen)
    const sum = (kind?: string) =>
      reports
        .filter((one) => kind === undefined || one.kind === kind)
        .reduce((all, one) => all + one.points, 0)
    return { points: { all: sum(), bug: sum('bug'), idea: sum('idea') }, reports }
  }

  const star = async (request: Request, number: number): Promise<Response> => {
    const parsed = starsTold.safeParse(await request.json())
    if (!parsed.success) return say(400, z.prettifyError(parsed.error))
    const { of, given, words } = parsed.data
    const one = kept.find((report) => report.number === number && report.told.reporter.id === of)
    if (!one) return missing()
    if (read(one).length === 0) return say(409, 'It has no answer yet.')
    one.stars = { given, words, at: now() }
    one.changed = now()
    return new Response(null, { status: 204 })
  }

  const within = async (request: Request, path: string, of: string, since: string) => {
    if (path === '') return hear(request)
    if (path === '/reports' && request.method === 'POST') return take(request)
    const stars = /^\/reports\/(\d+)\/stars$/.exec(path)
    if (stars) return star(request, Number(stars[1]))
    if (!of) return say(400, 'say of whom')
    if (path === '/reports' && request.method === 'DELETE') {
      kept = kept.filter(({ told }) => told.reporter.id !== of)
      return new Response(null, { status: 204 })
    }
    if (path === '/reports') return Response.json(ofReporter(of))
    if (path === '/reports/news') {
      const after = Date.parse(since)
      if (Number.isNaN(after)) return say(400, 'say since when')
      const isNews = ({ told, answers }: Kept) =>
        told.reporter.id === of && answers.some(({ out }) => out !== null && +out > after)
      return Response.json({ news: kept.filter(isNews).length })
    }
    const picture = /^\/reports\/(\d+)\/(?:answers\/(\d+)\/)?picture$/.exec(path)
    const one = kept.find(
      ({ number, told }) => number === Number(picture?.[1]) && told.reporter.id === of,
    )
    if (!picture || !one) return missing()
    return pictureOf(
      picture[2] === undefined
        ? one.told.picture?.data
        : read(one)[Number(picture[2]) - 1]?.picture,
    )
  }

  return {
    versions,
    /** Every report as it came in, the newest first. */
    reports: () => kept.map(({ told }) => told),

    refuseWith: (answer: typeof refusal) => {
      refusal = answer
    },

    /** An agent takes one, and says what became of it. */
    takeInHand: (number: number) => {
      for (const one of kept) if (one.number === number) one.isTaken = true
    },
    answer: (number: number, told: AnswerTold) => {
      const one = kept.find((report) => report.number === number)
      if (!one) throw new Error(`there is no report ${number}`)
      one.answers.push({ ...answerTold.parse(told), out: null })
      one.stars = null
      release()
    },

    fetch: async (request: Request): Promise<Response> => {
      const url = new URL(request.url)
      const address = `${url.origin}${url.pathname}`
      if (!address.startsWith(project)) return missing()
      if (refusal) return refusal()
      if (request.headers.get('authorization') !== `Bearer ${key}`)
        return say(401, 'Show the key of the sites.')
      const asked = (name: string) => url.searchParams.get(name) ?? ''
      return within(request, address.slice(project.length), asked('of'), asked('since'))
    },
  }
}

export type FakeReflex = ReturnType<typeof createFakeReflex>
