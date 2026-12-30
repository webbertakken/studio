import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { Answers, type WholeTake } from './answers'
import { unitsOf } from './hearings'
import { briefKey, type Judge, readMatter } from './matter'
import { resultsSchema, writeResults } from './results'

const judge: Judge = { model: 'a-judge', pipeline: 'a_judge', revision: 'r1', tasks: ['sound'] }

const heard = (id: string, dry: number): WholeTake => ({
  id,
  answers: { dry },
  likeness: 0.2,
  production: 6,
  enjoyment: 4,
  print: '',
  heard: null,
  change: null,
  measured: { seconds: 1, loudness: -20 },
})

type Choice = { readonly role: string; readonly model: string; readonly why: string }
const bench = (choices: readonly Choice[] = []): string => {
  const folder = mkdtempSync(join(tmpdir(), 'judge-results-'))
  const brief = 'A crate is set down on the quay.'
  // Neither id is among those kept aside.
  const cases = ['set-1', 'set-2'].map((id) => ({
    id,
    task: 'sound',
    suite: 'right-place',
    set: 'set',
    brief,
    takes: ['a', 'b'].map((take) => ({ take, file: `${take}.flac`, seconds: 1, sha256: take })),
    truth: { kind: 'labels', labels: { a: 1, b: 0 } },
    sure: 'made',
  }))
  const asked = {
    key: briefKey('sound', brief),
    task: 'sound',
    brief,
    questions: [{ id: 'dry', ask: 'Is it dry?', wants: 'yes' }],
    captions: [],
  }
  const write = (name: string, text: string) => writeFileSync(join(folder, name), text)
  write('cases.jsonl', cases.map((one) => `${JSON.stringify(one)}\n`).join(''))
  write('questions.jsonl', `${JSON.stringify(asked)}\n`)
  write('judges.json', JSON.stringify([judge]))
  write(
    'baselines.json',
    JSON.stringify({ files: { 'a.flac': { centroid: 1 }, 'b.flac': { centroid: 2 } } }),
  )
  write(
    'findings.json',
    JSON.stringify({
      judges: [
        {
          model: judge.model,
          label: 'A judge',
          licences: [],
          memoryGib: null,
          state: 'heard',
          downloadGb: null,
          loadSeconds: null,
          timings: [],
          note: null,
        },
      ],
      choices,
      limits: [],
      gaps: ['songs'],
    }),
  )
  return folder
}

const heardBench = (choices?: readonly Choice[]): string => {
  const folder = bench(choices)
  const units = unitsOf(readMatter(folder).cases)
  const result = { judge: 'a_judge', silence: { dry: 0.5 }, seconds: 1 }
  const takes = [heard('t0', 0.9), heard('t1', 0.2)]
  Answers.add(folder, Answers.of(judge, units, { ...result, takes }, new Date(0)))
  return folder
}

describe('the results of the benchmark', () => {
  it('tell the cases of a judge that was not chosen by its answers alone, and say so', () => {
    const { judges, cases } = writeResults(heardBench())

    expect(judges[0]?.weighedBy).toEqual({ sound: 'judge' })
    expect(cases[0]?.said[0]?.scores).toEqual([0.9, 0.2])
  })

  it('hold the scores, the cases and a schema a program can check them by', () => {
    const folder = heardBench([{ role: 'judge_sound', model: judge.model, why: 'It is alone.' }])

    const { scores, briefs, cases, gaps } = writeResults(folder)

    expect(scores.find(({ by, mix }) => by === 'a-judge' && mix === 'judge')).toMatchObject({
      set: 'set',
      cases: 2,
      unheard: 0,
      measure: 'pairs',
      // Both cases came out alike, which two cases do not prove.
      right: { value: 1, method: 'wilson' },
    })
    expect(scores.filter(({ mix }) => mix === 'dullness').map(({ by }) => by)).toEqual(['rival'])
    // The fit, twice the likeness of 0.2, and 0.06 of a production of 6.
    expect(cases[0]?.said).toEqual([
      { by: 'a-judge', scores: [1.66, 0.96], answers: [{ dry: 0.9 }, { dry: 0.2 }], right: 1 },
    ])
    expect(cases[0]?.truth).toEqual({ kind: 'labels', labels: { a: 1, b: 0 } })
    expect(briefs[cases[0]?.takes[0]?.brief ?? '']?.questions[0]?.ask).toBe('Is it dry?')
    expect(gaps).toEqual(['songs'])
    const written = (name: string) =>
      JSON.parse(readFileSync(join(folder, name), 'utf8')) as unknown
    expect(resultsSchema.safeParse(written('results.json')).success).toBe(true)
    expect(written('results.schema.json')).toEqual(
      JSON.parse(JSON.stringify(z.toJSONSchema(resultsSchema))),
    )
  })
})
