/**
 * What the writer of a casting really writes (README.md): its questions, its ideas and its rewrites for invented moments,
 * asked of the studio's words model with the studio's own prompts and read by its own reader.
 *
 * Usage: `yarn workspace @studio/app casting-words [<moment>:<questions|ideas|rewrites>]...`
 */
import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { SoundIdea } from '../../src/shared/audition/auditionApi'
import { SongPrompt } from '../../src/shared/audition/songPrompt'
import { SoundPrompt } from '../../src/shared/audition/soundPrompt'
import { textOf, usageOf } from '../../src/shared/brainstorm/wordsAnswer'
import { CastingMatter } from '../../src/shared/casting/castingMatter'
import type { Asked } from '../../src/shared/casting/castingWriter'
import type { JudgeQuestion } from '../../src/shared/types/audioJudge'
import { BENCH_SHEET } from './moments'

const BENCH = 'http://127.0.0.1:8798'
const CALLS = ['questions', 'ideas', 'rewrites'] as const
const OUT = join(import.meta.dirname, 'out')

const say = (line = '') => process.stdout.write(`${line}\n`)

/** The words model, asked by the bench's Worker. */
const write = async ({ messages, maxTokens, temperature }: Asked<unknown>): Promise<unknown> => {
  const response = await fetch(BENCH, {
    method: 'POST',
    body: JSON.stringify({ messages, max_tokens: maxTokens, temperature }),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
  return response.json()
}

const matterOf = (id: string): CastingMatter => {
  const moment = BENCH_SHEET.moments.find((one) => one.id === id)
  const matter =
    moment === undefined
      ? null
      : CastingMatter.of(moment.sound === undefined ? 'music' : 'sound', {
          sheet: BENCH_SHEET,
          moment,
        })
  if (matter === null) throw new Error(`no moment ${id}`)
  return matter
}

/** What a judge might have said of the first two ideas: the first misses two questions, the second a wish. */
const heardOf = (ideas: readonly SoundIdea[], questions: readonly JudgeQuestion[]) =>
  ideas.slice(0, 2).map((idea, index) => {
    const wanted = questions.filter((one) => one.wants === 'yes').map((one) => one.ask)
    return {
      id: `1${'ab'.charAt(index)}`,
      name: idea.name,
      prompt: SongPrompt.bare(SoundPrompt.bare(idea.prompt)),
      keep: wanted.slice(0, 4),
      repair: wanted.slice(index === 0 ? 4 : 5, 6),
      notes: [index === 0 ? 'Make it drier and closer.' : 'Less bright, and softer at the start.'],
    }
  })

const main = async () => {
  const named = process.argv.slice(2)
  const plan =
    named.length > 0
      ? named.map((one) => one.split(':'))
      : BENCH_SHEET.moments.flatMap(({ id }) => CALLS.map((call) => [id, call]))
  await mkdir(OUT, { recursive: true })
  const file = join(OUT, `${new Date().toISOString().replaceAll(':', '-')}.jsonl`)
  const known = new Map<
    string,
    { questions?: readonly JudgeQuestion[]; ideas?: readonly SoundIdea[] }
  >()
  let neurons = 0

  const ask = async <Answer>(id: string, call: string, asked: Asked<Answer>): Promise<Answer> => {
    const started = Date.now()
    const answer = await write(asked)
    const read = asked.read(answer)
    const usage = usageOf(answer)
    neurons += usage.neurons
    say(
      `\n== ${id}: ${call}, ${Date.now() - started} ms, ${usage.promptTokens} words in, ${usage.completionTokens} out`,
    )
    await appendFile(
      file,
      `${JSON.stringify({ id, call, text: textOf(answer), usage, reads: read.ok })}\n`,
    )
    if (read.ok) return read.value
    say(`DOES NOT READ, ${read.violation.message}:\n${textOf(answer)}`)
    return asked.fixed()
  }

  for (const [id = '', call = ''] of plan) {
    const matter = matterOf(id)
    const writer = CastingMatter.writer(matter)
    const so = known.get(id) ?? {}
    if (call === 'questions') {
      const { questions, captions } = await ask(id, call, writer.questions())
      for (const one of questions) say(`  ${one.wants.padEnd(3)} ${one.ask}`)
      for (const caption of captions) say(`  caption: ${caption}`)
      known.set(id, { ...so, questions })
    } else if (call === 'ideas') {
      const ideas = await ask(id, call, writer.ideas())
      for (const one of ideas) say(`  ${one.name}: ${one.prompt}`)
      known.set(id, { ...so, ideas })
    } else if (call === 'rewrites') {
      const heard = heardOf(
        so.ideas ?? writer.ideas().fixed(),
        so.questions ?? writer.questions().fixed().questions,
      )
      const written = await ask(id, call, writer.rewriting(heard))
      for (const one of heard) {
        say(`  ${one.id} was ${one.name}: ${one.prompt}`)
        say(`     missed: ${one.repair.join(' ')} ${one.notes.join(' ')}`)
        const now = written.get(one.id)
        say(now === undefined ? '     left out' : `     now ${now.name}: ${now.prompt}`)
      }
    } else throw new Error(`no such call: ${call}; one of ${CALLS.join(', ')}`)
  }
  say(`\n${plan.length} calls, ${Math.round(neurons)} neurons, kept in ${file}`)
}

await main()
