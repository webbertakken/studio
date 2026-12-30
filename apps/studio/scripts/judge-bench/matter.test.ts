import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { briefKey, isAside, isInSample, readMatter } from './matter'

const written = (files: Readonly<Record<string, string>>): string => {
  const folder = mkdtempSync(join(tmpdir(), 'judge-bench-'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text)
  return folder
}

const one = {
  id: 'set-001',
  task: 'sound',
  suite: 'right-place',
  set: 'set',
  brief: 'A crate is set down on the quay.',
  takes: [{ take: 'a', file: 'audio/a.flac', seconds: 1, sha256: 'a' }],
  truth: { kind: 'labels', labels: { a: 1 } },
  from: 'made',
  sure: 'made',
}
const key = briefKey('sound', one.brief)
const questions = {
  key,
  task: 'sound',
  brief: one.brief,
  questions: [{ id: 'q01', ask: 'Is it a knock?', wants: 'yes' }],
  captions: ['A knock.'],
}
const files = {
  'cases.jsonl': `${JSON.stringify(one)}\n`,
  'questions.jsonl': `${JSON.stringify(questions)}\n`,
  'baselines.json': JSON.stringify({ files: { 'audio/a.flac': { seconds: 1, centroid: 900 } } }),
}

describe('the matter of the benchmark', () => {
  it('is read as its folder holds it', () => {
    const matter = readMatter(written(files))
    expect(matter.cases.map(({ id }) => id)).toEqual(['set-001'])
    expect(matter.asked.get(key)?.captions).toEqual(['A knock.'])
    expect(matter.centroids.get('audio/a.flac')).toBe(900)
    expect(matter.judges).toEqual([])
  })

  it('refuses a truth it cannot score', () => {
    const odd = JSON.stringify({ ...one, truth: { kind: 'guess' } })
    expect(() => readMatter(written({ ...files, 'cases.jsonl': odd }))).toThrow('invalid_union')
  })

  it('draws a sample of one in three from those kept aside and those not alike', () => {
    const ids = Array.from({ length: 3000 }, (_, index) => ({ id: `case-${index}` }))
    for (const some of [ids.filter(isAside), ids.filter((one) => !isAside(one))]) {
      const share = some.filter((one) => isInSample(one, 3)).length / some.length
      expect(share).toBeGreaterThan(0.27)
      expect(share).toBeLessThan(0.4)
    }
    expect(ids.every((one) => isInSample(one, 1))).toBe(true)
  })

  it('keeps the same cases aside each time, about one in five', () => {
    const aside = Array.from({ length: 1000 }, (_, index) => ({ id: `case-${index}` })).filter(
      isAside,
    )
    expect(aside.length).toBeGreaterThan(150)
    expect(aside.length).toBeLessThan(250)
  })
})
