/**
 * `judge --for sound|music --brief <file> <audio>...` (docs/specs/009-generation/audio-judges.md): any files heard by
 * the studio's judge. Each file is brought in, the hearing is queued and waited for, and what the judge said is
 * printed, a line a file.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { Codec, describeDecodeFailure } from '../../src/shared/kernel'
import {
  decodeHearingView,
  type HearingView,
  isHeardFile,
  PLAIN_QUESTIONS,
} from '../../src/shared/listening/hearingApi'
import {
  AudioJudgeResult,
  decodeJudgeQuestions,
  JUDGE_SUBJECTS,
  type JudgeQuestion,
  type JudgeSubject,
  takesRefusal,
} from '../../src/shared/types/audioJudge'
import { StudioError } from '../client/index'
import { table } from '../output'
import { type Command, type CommandContext, textFlag, usage } from '../registry'

const API = '/api/v1/generation/hearings'
const FIX = 'yarn studio judge --for sound --brief brief.md take-1.wav take-2.wav'
const POLL_MS = 3_000
/** A judge's first job downloads its weights, tens of gigabytes. */
const WAIT_SECONDS = 40 * 60
/** The most a judge writes notes on; a bare `--notes` asks for them all. */
const NOTES = 24

type Heard = { readonly id: string; readonly file: string; readonly bytes: Uint8Array<ArrayBuffer> }

const readText = async (path: string, what: string): Promise<string> => {
  try {
    return (await readFile(path, 'utf8')).trim()
  } catch {
    throw usage(`The ${what} ${path} cannot be read`, FIX)
  }
}

/** The questions of a file: JSON, as a hearing takes them. */
const questionsIn = async (path: string): Promise<readonly JudgeQuestion[]> => {
  const shape = '[{ "id": "dry-knock", "ask": "Is it a dry knock on wood?", "wants": "yes" }]'
  let value: unknown
  try {
    value = JSON.parse(await readText(path, 'questions'))
  } catch (error) {
    if (error instanceof StudioError) throw error
    throw usage(`${path} is no JSON; questions are ${shape}`, FIX)
  }
  const read = decodeJudgeQuestions(value)
  if (!read.ok)
    throw usage(`${path}: ${describeDecodeFailure(read.violation)}; questions are ${shape}`, FIX)
  return read.value
}

/** Each file under a name that says it in the answer: its own, and a number where two share one. */
const audioOf = (paths: readonly string[]): Promise<readonly Heard[]> =>
  Promise.all(
    paths.map(async (path, index) => {
      const bytes = await readFile(path).catch(() => {
        throw usage(`${path} cannot be read`, FIX)
      })
      const file = `${createHash('sha256').update(bytes).digest('hex')}${extname(path).toLowerCase()}`
      if (!isHeardFile(file)) throw usage(`${path} is no WAV or MP3 file`, FIX)
      const name = basename(path)
        .replace(/[^A-Za-z0-9._-]+/g, '-')
        .slice(-80)
      const isTwin = paths.some((other, at) => at !== index && basename(other) === basename(path))
      return { id: isTwin ? `${index + 1}-${name}` : name, file, bytes: new Uint8Array(bytes) }
    }),
  )

const subjectOf = (context: CommandContext): JudgeSubject => {
  const asked = textFlag(context, 'for')
  const subject = JUDGE_SUBJECTS.find((one) => one === asked)
  if (subject === undefined) throw usage('Say what is heard: --for sound, or --for music', FIX)
  return subject
}

const notesOf = (context: CommandContext): number => {
  const asked = context.args.flags.notes
  if (asked === undefined) return 0
  const count = asked === true ? NOTES : Number(asked)
  if (!Number.isInteger(count) || count < 0 || count > NOTES)
    throw usage(`--notes is a number from 0 to ${NOTES}`, FIX)
  return count
}

const wait = (milliseconds: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })

const settled = async (context: CommandContext, id: string): Promise<HearingView> => {
  const until = Date.now() + WAIT_SECONDS * 1000
  let said = ''
  while (Date.now() < until) {
    const view = await context.client().getJson(`${API}/${id}`, decodeHearingView)
    if (view.status === 'done') return view
    if (view.status === 'failed')
      throw new StudioError(
        'unexpected',
        `The hearing failed: ${view.error ?? 'no reason was given'}`,
        {
          fix: `yarn studio jobs show ${id}`,
        },
      )
    const now = view.status === 'claimed' ? `${view.model} listens` : 'waits for a machine'
    if (now !== said) context.say(`  ${now}`)
    said = now
    await wait(POLL_MS)
  }
  throw new StudioError(
    'unexpected',
    `The hearing ${id} is not done after ${WAIT_SECONDS / 60} minutes`,
    {
      fix: `yarn studio jobs show ${id}`,
    },
  )
}

const percent = (value: number): string => `${Math.round(value * 100)}%`

/** What a take stands at, and whether that is enough; a take that was not heard has no place. */
const scoreOf = (take: HearingView['order'][number] | undefined): string =>
  take === undefined
    ? '-'
    : `${take.score.toFixed(2)}${take.isGoodEnough === false ? ' too little' : ''}`

/**
 * What the judge said, a line a file and the best first: how sure it is of "yes" to each question, and under them what
 * silence gave, which is taken off nothing. Takes of one place are a tie.
 */
const linesOf = ({ model, questions, result, order }: HearingView): string[] => {
  if (result === null) return ['The judge said nothing']
  const placed = new Map(order.map((take, index) => [take.id, { ...take, index }]))
  const heard = AudioJudgeResult.heardOf(result).toSorted(
    (one, other) => (placed.get(one.id)?.index ?? 0) - (placed.get(other.id)?.index ?? 0),
  )
  const failed = result.takes.filter(AudioJudgeResult.isFailed)
  return [
    `${model} heard ${heard.length} in ${Math.round(result.seconds)} s; each number is how sure it is of "yes"`,
    ...questions.map(({ id, ask, wants }) => `  ${id}: ${ask} (wanted: ${wants})`),
    ...table([
      [
        'place',
        'take',
        'score',
        'fit',
        'weakest',
        ...questions.map((one) => one.id),
        'production',
        'enjoyment',
        'notes',
      ],
      ...heard.map((take) => [
        String(placed.get(take.id)?.rank ?? '-'),
        take.id,
        scoreOf(placed.get(take.id)),
        percent(placed.get(take.id)?.fit ?? 0),
        percent(placed.get(take.id)?.weakest ?? 0),
        ...questions.map((one) => percent(take.answers[one.id] ?? 0)),
        take.production.toFixed(1),
        take.enjoyment.toFixed(1),
        [take.heard, take.change].filter((words) => words !== null).join(' ') || '-',
      ]),
      [
        '-',
        '(silence)',
        '-',
        '-',
        '-',
        ...questions.map((one) => percent(result.silence[one.id] ?? 0)),
        '-',
        '-',
        '-',
      ],
    ]),
    ...(order.some((take) => take.isGoodEnough === null)
      ? [
          'Which are good enough is told only of what is described as well: add --caption "a dry knock on wood"',
        ]
      : []),
    ...failed.map((take) => `${take.id} was not heard: ${take.failed}`),
  ]
}

const judgeCommand: Command = {
  path: ['judge'],
  usage: '--for sound|music --brief <file> [--questions <file>] [--caption <words>] <audio>...',
  summary: 'has sounds or songs heard by the studio’s judge, against what they are for',
  flags: {
    for: 'sound or music: which judge hears',
    brief: 'a file that says what the sounds are for, in words',
    questions: 'a JSON file of 1 to 16 yes or no questions; small ones of the brief tell the most',
    caption: 'a sentence that describes the wanted sound, to compare the takes with',
    notes: `the judge's words on the best takes, so many (alone: ${NOTES})`,
  },
  run: async (context) => {
    const subject = subjectOf(context)
    const briefFile = textFlag(context, 'brief')
    if (briefFile === null) throw usage('Say what they are for: --brief <file>', FIX)
    const refusal = takesRefusal(subject, context.operands.length)
    if (refusal !== null) throw usage(refusal, FIX)
    const questionsFile = textFlag(context, 'questions')
    const caption = textFlag(context, 'caption')
    const notes = notesOf(context)
    const brief = await readText(briefFile, 'brief')
    const questions =
      questionsFile === null ? PLAIN_QUESTIONS[subject] : await questionsIn(questionsFile)
    const audio = await audioOf(context.operands)
    const client = context.client()
    for (const { file, bytes } of audio)
      await client.putBytes(
        `${API}/files/${file}`,
        { bytes, contentType: 'application/octet-stream' },
        Codec.object({ file: Codec.string }),
      )
    const { id } = await client.postJson(
      API,
      {
        subject,
        brief,
        questions,
        captions: caption === null ? [] : [caption],
        notes,
        takes: audio.map((one) => ({ id: one.id, file: one.file })),
      },
      Codec.object({ id: Codec.string }),
    )
    const view = await settled(context, id)
    return { lines: linesOf(view), json: view }
  },
}

export const judgeCommands: ReadonlyArray<Command> = [judgeCommand]
