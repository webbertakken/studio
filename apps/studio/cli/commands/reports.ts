/**
 * `yarn studio reports` (docs/specs/012-reports/reports.md, By the command line): an agent says what is wrong with the studio
 * or could be better, by the name of its person, and reads what became of all that was reported so.
 */
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { base64Of, PictureFormat } from '../../src/shared/kernel'
import { Ladder, pointsInWords } from '../../src/shared/reports/ladder'
import {
  REPORT_LIMITS,
  reportTaken,
  type SeenReport,
  type SeenReports,
  seenReports,
} from '../../src/shared/reports/reportsApi'
import { StudioError } from '../client/index'
import { when } from '../output'
import { type Command, type CommandContext, operand, textFlag, usage } from '../registry'
import { by } from './auditionShared'

const REPORTS = '/api/v1/reports'

const STANDS: Readonly<Record<SeenReport['stands'], string>> = {
  saved: 'saved, on its way',
  received: 'received',
  looking: 'being looked at',
  done: 'done',
  declined: 'will not be done',
  back: 'open again',
}

const all = async (context: CommandContext): Promise<SeenReports> =>
  context.client().getJson(REPORTS, by(seenReports))

const lineOf = (one: SeenReport): string => {
  const parts = [
    one.number === null ? '-' : String(one.number),
    STANDS[one.stands],
    one.kind,
    one.title,
    ...(one.points > 0 ? [pointsInWords(one.points)] : []),
    ...(one.stars ? [`${one.stars.given} of 5 stars`] : []),
  ]
  return parts.join('  ')
}

const AWAY = 'What became of them could not be read just now; these wait in the studio:'

const list: Command = {
  path: ['reports', 'list'],
  usage: '',
  summary: 'what you reported of the studio, the newest first, and how each stands',
  run: async (context) => {
    const seen = await all(context)
    const { points, reports, isWhole } = seen
    const step = Ladder.reached(points.all)
    return {
      lines: [
        ...(isWhole ? [`${pointsInWords(points.all)}${step ? `, ${step.name}` : ''}`] : [AWAY]),
        ...(reports.length === 0 ? ['Nothing is reported yet'] : reports.map(lineOf)),
      ],
      json: seen,
    }
  },
}

const numberOf = (context: CommandContext, command: Command): number => {
  const written = operand(context, command, 0, 'number')
  if (!/^[1-9]\d*$/.test(written))
    throw usage(`A report is named by its number, not ${written}`, 'yarn studio reports list')
  return Number(written)
}

const show: Command = {
  path: ['reports', 'show'],
  usage: '<number>',
  summary: 'one report with every answer to it',
  run: async (context) => {
    const number = numberOf(context, show)
    const report = (await all(context)).reports.find((one) => one.number === number)
    if (!report)
      throw new StudioError('notFound', `There is no report ${number} of yours`, {
        fix: 'yarn studio reports list',
      })
    return {
      lines: [
        lineOf(report),
        `  reported ${when(report.at)}${report.hasPicture ? ', with a picture' : ''}`,
        ...(report.details === null ? [] : [`  ${report.details}`]),
        ...report.answers.flatMap(({ at, words, hasPicture, by: whose }, index) => [
          `  ${whose} answered ${when(at)}${hasPicture ? `, with a picture (--answer ${index + 1})` : ''}`,
          `    ${words}`,
        ]),
        ...(report.stars?.words ? [`  You said: ${report.stars.words}`] : []),
      ],
      json: report,
    }
  },
}

const pictureIn = async (path: string): Promise<{ data: string; source: 'uploaded' }> => {
  const fix = 'yarn studio reports send <title> --picture <file>'
  const bytes = await readFile(path).catch((error: unknown) => {
    throw usage(`The picture could not be read (${String(error)})`, fix)
  })
  const format = PictureFormat.sniff(bytes)
  if (format === null) throw usage('A picture is a PNG, a JPEG or a WebP', fix)
  if (bytes.byteLength > REPORT_LIMITS.pictureBytes) throw usage('A picture has at most 1 MB', fix)
  return {
    data: `data:${PictureFormat.contentTypeOf(format)};base64,${base64Of(bytes)}`,
    source: 'uploaded',
  }
}

const send: Command = {
  path: ['reports', 'send'],
  usage: '<title>',
  summary:
    'report what is wrong with the studio, or could be better; leave out personal information',
  flags: {
    idea: 'it could be better, and is no bug',
    details: 'more about it: what you did, what came, and what you expected',
    page: 'where it is, such as /audition/<game>?tab=sounds or the route of the API',
    error: 'what was said as it failed, word for word',
    picture: 'a PNG, JPEG or WebP of at most 1 MB',
  },
  run: async (context) => {
    const title = operand(context, send, 0, 'title')
    const [error, picture] = [textFlag(context, 'error'), textFlag(context, 'picture')]
    const report = {
      id: randomUUID(),
      kind: context.args.flags['idea'] === true ? 'idea' : 'bug',
      title,
      details: textFlag(context, 'details'),
      page: textFlag(context, 'page'),
      context: [['Sent from', 'the command line']],
      errors: error === null ? [] : [{ at: new Date().toISOString(), said: error }],
      picture: picture === null ? null : await pictureIn(picture),
    }
    const taken = await context.client().postJson(REPORTS, report, by(reportTaken))
    return { lines: ['Reported; `yarn studio reports list` says how it stands'], json: taken }
  },
}

const rate: Command = {
  path: ['reports', 'rate'],
  usage: '<number> <stars>',
  summary: 'say how well an answer did, with 1 to 5 stars; 1 or 2 with words opens it again',
  flags: { words: 'what is still missing' },
  run: async (context) => {
    const number = numberOf(context, rate)
    const given = Number(operand(context, rate, 1, 'stars'))
    if (![1, 2, 3, 4, 5].includes(given))
      throw usage('Stars are 1 to 5', `yarn studio reports rate ${number} 5`)
    const stars = { given, words: textFlag(context, 'words') }
    await context.client().request('POST', `${REPORTS}/${number}/stars`, { json: stars })
    return { lines: [`Report ${number} has ${given} of 5 stars`], json: { number, ...stars } }
  },
}

const picture: Command = {
  path: ['reports', 'picture'],
  usage: '<number>',
  summary: 'keep the picture of a report, or that of an answer, in a file',
  flags: { to: 'the file', answer: 'which answer, counted from 1' },
  run: async (context) => {
    const number = numberOf(context, picture)
    const [to, nth] = [textFlag(context, 'to'), textFlag(context, 'answer')]
    if (to === null)
      throw usage('Say where to keep it', `yarn studio reports picture ${number} --to <file>`)
    const within = nth === null ? '' : `answers/${encodeURIComponent(nth)}/`
    const bytes = await context.client().download(`${REPORTS}/${number}/${within}picture`)
    await writeFile(to, bytes)
    return { lines: [`${to}, ${bytes.byteLength} bytes`], json: { file: to } }
  },
}

export const reportsCommands: readonly Command[] = [list, show, send, rate, picture]
