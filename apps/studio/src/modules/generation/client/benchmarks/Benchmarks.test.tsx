// Rules: audio-judges.md, "Benchmark": the judges side by side, a number that may be luck looks and reads otherwise, and
// the cases are the owner's.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { JudgeBenchmark, judgeBenchmark } from '../../../../shared/listening/judgeBenchmark'
import { harbourBenchmark } from '../../../../shared/listening/judgeBenchmark.fixture'
import { Benchmarks, type BenchmarksPlace } from './Benchmarks'
import type { LoadedBenchmark, ReadCases } from './benchmarksApi'

const whole = judgeBenchmark.parse(harbourBenchmark({ files: [`${'a'.repeat(64)}.flac`] }))
const NOBODY = { sound: null, music: null }

const readCases: ReadCases = async (test) => {
  const cases = JudgeBenchmark.casesByTest(whole).get(test)
  if (cases === undefined) throw new Error(`no test ${test}`)
  return { ok: true, value: cases }
}

const Page = ({
  start = { subject: 'sound', opened: null },
  read = readCases,
  ...loaded
}: Partial<LoadedBenchmark> & { start?: BenchmarksPlace; read?: ReadCases }) => {
  const [place, setPlace] = useState(start)
  return (
    <Benchmarks
      numbers={whole}
      opensCases
      defaults={NOBODY}
      {...loaded}
      place={place}
      onMove={setPlace}
      readCases={read}
    />
  )
}

const wide = () => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1_180)
afterEach(() => vi.restoreAllMocks())

const cell = (test: string, judge: string) => {
  const table = screen.getByRole('table')
  const names = within(table)
    .getAllByRole('columnheader')
    .map((one) => one.textContent)
  const row = within(table).getByRole('row', { name: new RegExp(`^${test}`) })
  const at = names.findIndex((name) => name.startsWith(judge))
  return within(row).getAllByRole('cell')[at - 1] ?? never()
}
const never = (): never => {
  throw new Error('it is not there')
}

describe('who judges', () => {
  it('is said with why, and that nobody does until a judge is switched on', () => {
    render(<Page />)

    expect(
      screen.getByRole('heading', { name: 'For sounds the benchmark chose Harbour Ear' }),
    ).toBeDefined()
    expect(screen.getByText(/nobody judges sounds now/)).toBeDefined()
    expect(screen.getByText(/asks the least of a machine/)).toBeDefined()
  })

  it('is the studio’s own choice where there is one, and says when the benchmark chose otherwise', async () => {
    render(<Page defaults={{ sound: 'harbour-ear', music: 'gull' }} />)

    expect(
      screen.getByRole('heading', { name: 'The studio listens to sounds with Harbour Ear' }),
    ).toBeDefined()
    await userEvent.click(screen.getByRole('radio', { name: 'Songs' }))
    expect(
      screen.getByRole('heading', { name: 'The studio listens to songs with Gull' }),
    ).toBeDefined()
    expect(screen.getByText('The benchmark chose Harbour Ear instead.')).toBeDefined()
  })

  it('is nobody before a benchmark was brought in', () => {
    render(<Page numbers={null} />)

    expect(screen.getByText(/No benchmark was brought in yet/)).toBeDefined()
  })
})

describe('the numbers', () => {
  it('stand side by side, each with what a reader has to know before he trusts it', () => {
    wide()
    render(<Page />)

    expect(cell('A spoiled take', 'Harbour Ear').textContent).toMatch(/^7 to 9 of 10:/)
    expect(cell('The owner’s own ears', 'Harbour Ear').textContent).toContain('may be luck')
    expect(cell('The right words', 'Foghorn').textContent).toContain('heard 7 of 25')
    expect(cell('The owner’s own ears', 'Foghorn').textContent).toBe('Not measured')
  })

  it('stand one judge under the other where the columns have no room', () => {
    render(<Page />)

    expect(screen.queryByRole('table')).toBeNull()
    const spoiled = screen.getByRole('region', { name: 'A spoiled take' })
    expect(within(spoiled).getAllByRole('listitem')).toHaveLength(3)
  })

  it('say what was left out and why, and open nothing for a member', () => {
    wide()
    render(<Page opensCases={false} />)

    expect(screen.getByText('Wreckers’ Choir (CC-BY-NC-4.0)')).toBeDefined()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('the cases behind a number', () => {
  const open = async () => {
    render(<Page />)
    const test = screen.getByRole('region', { name: 'The right words' })
    await userEvent.click(within(test).getAllByRole('button')[1] ?? never())
    return screen.findByRole('region', { name: 'The right words: what Gull made of each case' })
  }

  it('open under it, and close again', async () => {
    const cases = await open()

    expect(await within(cases).findByRole('button', { name: 'All 25' })).toBeDefined()
    const number = screen.getByRole('button', { expanded: true })
    await userEvent.click(number)
    expect(screen.queryByRole('region', { name: /what Gull made/ })).toBeNull()
  })

  it('open to their takes, with what each is and where each judge put it', async () => {
    const cases = await open()
    const [first] = await within(cases).findAllByRole('button', { name: /A boat docks/ })
    await userEvent.click(first ?? never())

    const takes = within(cases).getByRole('region', { name: 'The takes' })
    expect(within(takes).getAllByRole('button', { name: /^Play take/ })).toHaveLength(2)
    expect(within(takes).getByText('Its own words')).toBeDefined()
    expect(
      within(takes)
        .getAllByRole('columnheader')
        .map((one) => one.textContent),
    ).toEqual(['Take', 'What it is', 'Gull', 'Harbour Ear', 'Foghorn'])
  })

  it('can be only those where it was wrong', async () => {
    const start = { subject: 'sound', opened: { test: 'webber', judge: 'gull' } } as const
    render(<Page start={start} />)

    const only = await screen.findByRole('button', { name: /^Where it was wrong/ })
    await userEvent.click(only)

    expect(only.textContent).toMatch(/ 12$/)
    expect(screen.getAllByText(/^The owner’s came/)).toHaveLength(8)
    await userEvent.click(screen.getByRole('button', { name: 'Show 4 more' }))
    expect(screen.getAllByText(/^The owner’s came/)).toHaveLength(12)
  })

  it('tell what was asked and answered', async () => {
    const start = { subject: 'sound', opened: { test: 'webber', judge: 'gull' } } as const
    render(<Page start={start} />)
    await userEvent.click(
      (await screen.findAllByRole('button', { name: /A boat docks/ }))[0] ?? never(),
    )

    await userEvent.click(screen.getByText(/What Gull was asked/))

    expect(screen.getByRole('row', { name: /Is there a voice\? no \d+%/ })).toBeDefined()
  })

  it('say when they cannot be fetched, and are fetched again by a press', async () => {
    const read = vi
      .fn<ReadCases>()
      .mockResolvedValueOnce({
        ok: false,
        status: 0,
        error: { error: 'The studio cannot be reached', code: 'unavailable' },
      })
      .mockImplementation(readCases)
    render(
      <Page start={{ subject: 'sound', opened: { test: 'webber', judge: 'gull' } }} read={read} />,
    )

    expect((await screen.findByRole('alert')).textContent).toContain('cannot be reached')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'All 30' })).toBeDefined()
  })
})
