// Rules: audio-judges.md: any files are heard by the studio's judge, and what it said is printed, a line a file.
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { HearingView } from '../../src/shared/listening/hearingApi'
import { HARBOUR_HEARING, heardTake } from '../../src/shared/types/hearing.fixture'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand } from '../registry'
import { judgeCommands } from './judge'

const ID = '5fa1c0de-0000-4000-8000-000000000003'

const DONE: HearingView = {
  id: ID,
  status: 'done',
  model: 'harbour-judge',
  subject: 'sound',
  questions: HARBOUR_HEARING.questions,
  error: null,
  result: {
    judge: 'harbour_judge',
    silence: { 'dry-knock': 0.31, voice: 0.02 },
    takes: [
      {
        ...heardTake('knock.wav', { 'dry-knock': 0.87, voice: 0.04 }),
        heard: 'A dry knock.',
        change: 'Make the tail shorter.',
      },
      { id: 'broken.wav', failed: 'no sound could be read' },
    ],
    seconds: 41.2,
  },
  order: [
    {
      id: 'knock.wav',
      rank: 1,
      score: 1.68,
      fit: 0.92,
      weakest: 0.87,
      isGoodEnough: true,
      met: { 'dry-knock': 0.87, voice: 0.96 },
    },
  ],
}

let folder: string
let sent: { readonly method: string; readonly path: string; readonly body: unknown }[]

const at = (name: string) => join(folder, name)

const run = async (answer: HearingView, ...argv: string[]) => {
  const fetchImpl: typeof fetch = async (url, init) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname
    const method = init?.method ?? 'GET'
    sent.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    if (method === 'PUT') return Response.json({ file: path.split('/').at(-1) }, { status: 201 })
    return method === 'POST' ? Response.json({ id: ID }, { status: 201 }) : Response.json(answer)
  }
  const args = parseArgs(['judge', ...argv])
  const found = findCommand(judgeCommands, args.positionals)
  if (found === null) throw new Error('no such command')
  return found.command.run({
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => new StudioClient('https://studio.test', { get: async () => 'token' }, fetchImpl),
    tokenFile: new TokenFile(),
    fetchImpl,
    say: () => undefined,
    openBrowser: async () => false,
  })
}

beforeEach(async () => {
  sent = []
  folder = await mkdtemp(join(tmpdir(), 'studio-judge-'))
  await writeFile(at('brief.md'), 'A crate is set down on the quay.\n')
  await writeFile(at('knock.wav'), 'one')
  await writeFile(at('broken.wav'), 'two')
  await writeFile(at('questions.json'), JSON.stringify(HARBOUR_HEARING.questions))
})

describe('yarn studio judge', () => {
  it('brings every file in, asks once and prints what the judge said', async () => {
    const { lines, json } = await run(
      DONE,
      '--for=sound',
      `--brief=${at('brief.md')}`,
      `--questions=${at('questions.json')}`,
      '--caption=a dry knock',
      '--notes=2',
      at('knock.wav'),
      at('broken.wav'),
    )

    expect(sent.map(({ method }) => method)).toEqual(['PUT', 'PUT', 'POST', 'GET'])
    expect(sent[2]?.body).toMatchObject({
      subject: 'sound',
      brief: 'A crate is set down on the quay.',
      questions: HARBOUR_HEARING.questions,
      captions: ['a dry knock'],
      notes: 2,
      takes: [{ id: 'knock.wav' }, { id: 'broken.wav' }],
    })
    expect(json).toEqual(DONE)
    expect(lines.join('\n')).toBe(
      [
        'harbour-judge heard 1 in 41 s; each number is how sure it is of "yes"',
        '  dry-knock: Is it a dry knock on wood? (wanted: yes)',
        '  voice: Is there a voice? (wanted: no)',
        'place  take       score  fit  weakest  dry-knock  voice  production  enjoyment  notes',
        '1      knock.wav  1.68   92%  87%      87%        4%     6.0         6.0        A dry knock. Make the tail shorter.',
        '-      (silence)  -      -    -        31%        2%     -           -          -',
        'broken.wav was not heard: no sound could be read',
      ].join('\n'),
    )
  })

  it('says which are too little, and that nobody can say so of what was not described', async () => {
    const asked = ['--for=sound', `--brief=${at('brief.md')}`, at('knock.wav')]
    const judged = async (isGoodEnough: boolean | null) => {
      const order = DONE.order.map((take) => ({ ...take, isGoodEnough }))
      return (await run({ ...DONE, order }, ...asked)).lines.join('\n')
    }

    expect(await judged(false)).toContain('1.68 too little')
    expect(await judged(null)).toMatch(/ 1\.68 [^]*add --caption/)
  })

  it.each([
    ['nothing says what is heard', ['--brief', 'brief.md', 'knock.wav'], '--for sound'],
    ['there is no brief', ['--for', 'sound', 'knock.wav'], '--brief'],
    ['there is nothing to hear', ['--for', 'sound', '--brief', 'brief.md'], '1 to 64'],
    ['a file is no sound', ['--for', 'sound', '--brief', 'brief.md', 'brief.md'], 'WAV or MP3'],
    ['a file is gone', ['--for', 'sound', '--brief', 'brief.md', 'gone.wav'], 'cannot be read'],
    [
      'the questions are none',
      ['--for', 'sound', '--brief', 'brief.md', '--questions', 'brief.md', 'knock.wav'],
      'questions are',
    ],
  ])('sends nothing when %s', async (_, argv, why) => {
    const placed = argv.map((word) => (word.includes('.') ? at(word) : word))

    await expect(run(DONE, ...placed)).rejects.toThrow(why)
    expect(sent).toEqual([])
  })

  it('says why a hearing failed', async () => {
    const failed: HearingView = { ...DONE, status: 'failed', result: null, error: 'out of memory' }

    await expect(
      run(failed, '--for', 'sound', '--brief', at('brief.md'), at('knock.wav')),
    ).rejects.toThrow('out of memory')
  })
})
