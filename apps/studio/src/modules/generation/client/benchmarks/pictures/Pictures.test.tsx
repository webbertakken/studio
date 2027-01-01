// Rules: picture-benchmark.md, "The page".
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  BenchPush,
  Comparison,
  ShownResult,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import { harbourPictures } from '../../../../../shared/pictureBenchmark/pictureBenchmark.fixture'
import { pairOf, standingOf } from '../../../../../shared/pictureBenchmark/standing'
import { allowModalDialogs } from '../../../../../test/modalDialogs'
import { nextZoom, spotUnder, WHOLE } from './CasePicture'
import { Pictures } from './Pictures'
import type { PicturesPlace, PutToWork, Say } from './picturesApi'

const file = (letter: string) => `${letter.repeat(64)}.webp`
const files = { original: file('a'), raw: file('b'), composite: file('c'), matched: file('d') }
const START: PicturesPlace = { mode: 'removal', reference: null, other: null, caseId: null }

/** As the studio answers it. */
const shownAt = (
  { mode, reference, other }: PicturesPlace,
  {
    push = harbourPictures(files),
    chosen = 'gannet',
    each = {},
  }: {
    readonly push?: BenchPush
    readonly chosen?: string | null
    /** Said of every result. */
    readonly each?: Partial<ShownResult>
  } = {},
): Comparison => {
  const cases = push.cases.filter((one) => one.mode === mode)
  const results = push.results.map((one) => ({
    ...one,
    owner: { verdict: null, note: null },
    ...each,
  }))
  const models = push.models.map((model) => ({
    ...model,
    standing: standingOf(
      results.filter(
        ({ modelId, caseId }) => modelId === model.id && cases.some(({ id }) => id === caseId),
      ),
    ),
  }))
  const decision = push.decisions.find((one) => one.mode === mode) ?? null
  const pair = pairOf(
    models,
    { reference, other },
    { chosen, recommended: decision?.modelId ?? null },
  )
  return {
    mode,
    caseCount: cases.length,
    models,
    chosen: chosen === null ? null : { modelId: chosen, since: '2026-12-13T10:00:00.000Z' },
    recommended: decision,
    pair,
    cases: cases.map((one) => ({
      ...one,
      results: Object.fromEntries(
        results
          .filter(
            ({ caseId, modelId }) =>
              caseId === one.id && (modelId === pair.reference || modelId === pair.other),
          )
          .map((own) => [own.modelId, own]),
      ),
    })),
  }
}

const Page = ({
  start = START,
  putToWork = async () => ({ ok: true, value: undefined }),
  onGiven = async () => undefined,
  onPlace = () => undefined,
  say = async () => ({ ok: true, value: undefined }),
  change = (shown) => shown,
  ...told
}: {
  start?: PicturesPlace
  putToWork?: PutToWork
  onGiven?: () => Promise<void>
  onPlace?: (place: PicturesPlace) => void
  say?: Say
  change?: (shown: Comparison) => Comparison
} & NonNullable<Parameters<typeof shownAt>[1]>) => {
  const [place, setPlace] = useState(start)
  /** What the studio answers once it is read again. */
  const [kept, setKept] = useState<Partial<ShownResult>>({})
  const last = useRef<Partial<ShownResult>>({})
  return (
    <Pictures
      shown={change(shownAt(place, { ...told, each: { ...told.each, ...kept } }))}
      place={place}
      onMove={async (next) => {
        onPlace(next)
        setPlace(next)
      }}
      linkTo={({ caseId }) => `https://studio.test/benchmarks?case=${caseId}`}
      work={{ putToWork, onGiven }}
      judging={{
        say: (result, owner) => {
          last.current = { owner }
          return say(result, owner)
        },
        onSaid: async () => setKept(last.current),
      }}
    />
  )
}

const caseOf = (title: string) =>
  screen.getByRole('heading', { name: title }).closest('li') ?? document.body
const quay = () => within(caseOf('The quay at low tide'))
const sources = (title: string) =>
  within(caseOf(title))
    .getAllByRole<HTMLImageElement>('img')
    .map(({ src }) => src.split('/').at(-1))

let isStill = false
beforeEach(() => {
  isStill = false
  allowModalDialogs()
  vi.stubGlobal('matchMedia', () => ({ matches: isStill }))
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the two models', () => {
  it('are the one at work and the recommended one, each with how it stands', () => {
    render(<Page />)

    const [atWork] = screen.getAllByRole('region', { name: 'Gannet' })
    expect(screen.getByLabelText<HTMLSelectElement>('One model').value).toBe('gannet')
    expect(screen.getByLabelText<HTMLSelectElement>('The other model').value).toBe('petrel')
    expect(atWork?.textContent).toContain('At work since 13 Dec 2026')
    expect(screen.getByText('Recommended')).toBeDefined()
  })

  it('stand apart in the list from those that never ran, with what those lack', () => {
    render(<Page />)

    const list = within(screen.getByLabelText('One model'))
    expect(
      within(list.getByRole('group', { name: 'Tested' }))
        .getAllByRole('option')
        .map(({ textContent }) => textContent),
    ).toContain('Petrel · Harbour Works · 4 of 8')
    expect(
      within(list.getByRole('group', { name: 'Not tested' })).getByRole('option').textContent,
    ).toBe('Puffin · Harbour Works · Needs a key')
  })

  it('are chosen by the reader, and named in the address', async () => {
    const onPlace = vi.fn()
    render(<Page onPlace={onPlace} />)

    await userEvent.selectOptions(screen.getByLabelText('The other model'), 'puffin')

    expect(onPlace).toHaveBeenCalledWith({
      mode: 'removal',
      reference: 'gannet',
      other: 'puffin',
      caseId: null,
    })
    await waitFor(() => expect(quay().getByText('Needs a key')).toBeDefined())
  })

  it('leave a way to the one at work and the recommended one', async () => {
    render(
      <Page start={{ ...START, reference: 'puffin', other: 'cormorant-of-the-outer-skerries' }} />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Petrel' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Petrel' })).toBeNull())
    expect(screen.getByLabelText<HTMLSelectElement>('The other model').value).toBe('petrel')
    expect(screen.getByRole('button', { name: 'Gannet' })).toBeDefined()
  })

  it('say why one is recommended, with its words as they were meant', async () => {
    render(<Page />)

    await userEvent.click(screen.getByText('Why Petrel is recommended'))

    expect(screen.getByText('It passes most:').tagName).toBe('STRONG')
    expect(screen.getByText(/Worth another look/).dataset['depth']).toBe('1')
  })

  it('tell all numbers, and of pictures from words only those that say something', () => {
    const { unmount } = render(<Page />)
    expect(screen.getByRole('rowheader', { name: 'The whole picture moved' })).toBeDefined()
    expect(
      screen.getByRole('cell', { name: 'up to 11 of 255; from 13 on it counts' }),
    ).toBeDefined()
    expect(screen.getByRole('cell', { name: '8, 1 without a picture' })).toBeDefined()
    unmount()

    render(<Page start={{ ...START, mode: 'generate' }} />)
    expect(screen.queryByRole('rowheader', { name: 'The whole picture moved' })).toBeNull()
  })

  it('say that nothing does the work yet, and that nothing is recommended', () => {
    render(<Page chosen={null} push={{ ...harbourPictures(files), decisions: [] }} />)

    expect(screen.getByText('No model does this yet.')).toBeDefined()
    expect(screen.getByText('Nothing is recommended yet.')).toBeDefined()
  })

  it('names a model at work that was never benchmarked', () => {
    render(<Page chosen="auk" />)

    expect(screen.getByText(/At work:/).textContent).toBe('At work: auk')
  })
})

describe('giving the work to a model', () => {
  const push = harbourPictures(files)
  /** One the studio can run, as its routes say. */
  const runnable: BenchPush = {
    ...push,
    models: push.models.map((model) =>
      model.id === 'petrel' ? { ...model, id: 'flux-3', label: 'Flux' } : model,
    ),
    results: push.results.map((one) =>
      one.modelId === 'petrel' ? { ...one, modelId: 'flux-3' } : one,
    ),
    decisions: push.decisions.map((one) => ({ ...one, modelId: 'flux-3' })),
  }

  it('is one press of the owner, and the same two stay compared', async () => {
    const putToWork = vi.fn<PutToWork>(async () => ({ ok: true, value: undefined }))
    const onPlace = vi.fn()
    const onGiven = vi.fn(async () => undefined)
    render(<Page {...{ push: runnable, putToWork, onPlace, onGiven }} />)

    await userEvent.click(screen.getByRole('button', { name: 'Let it remove things' }))

    expect(putToWork).toHaveBeenCalledWith('removal', 'flux-3')
    expect(onPlace).toHaveBeenCalledWith({
      mode: 'removal',
      reference: 'gannet',
      other: 'flux-3',
      caseId: null,
    })
    expect(onGiven).toHaveBeenCalledOnce()
  })

  it('says why it was refused', async () => {
    const putToWork: PutToWork = async () => ({
      ok: false,
      status: 400,
      error: { error: 'It cannot remove', code: 'bad_request' },
    })
    render(<Page push={runnable} putToWork={putToWork} />)

    await userEvent.click(screen.getByRole('button', { name: 'Let it remove things' }))

    expect(screen.getByRole('alert').textContent).toBe('It cannot remove')
  })

  it('is not offered for what the studio cannot run, nor to a member', () => {
    const { unmount } = render(<Page />)
    expect(screen.queryByRole('button', { name: /^Let it/ })).toBeNull()
    unmount()

    render(<Page push={runnable} change={(shown) => ({ ...shown, cases: null })} />)
    expect(screen.queryByRole('button', { name: /^Let it/ })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'The quay at low tide' })).toBeNull()
  })
})

describe('a case', () => {
  it('shows what would ship beside the original, and what was expected', () => {
    render(<Page />)

    expect(sources('The quay at low tide')).toEqual([
      files.original,
      files.composite,
      files.composite,
    ])
    expect(quay().getByText('the gull gone, bollard whole')).toBeDefined()
  })

  it('shows all that came back, or its colours matched', async () => {
    render(<Page />)

    await userEvent.click(quay().getByRole('radio', { name: 'Raw' }))
    expect(sources('The quay at low tide').slice(1)).toEqual([files.raw, files.raw])
    await userEvent.click(quay().getByRole('radio', { name: 'Colour-matched' }))
    expect(sources('The quay at low tide').slice(1)).toEqual([files.matched, files.matched])
    expect(quay().getAllByRole('button', { name: '2 of 2 checks' })).toHaveLength(2)
  })

  it('says so where a result has no such picture', async () => {
    const push = harbourPictures(files)
    const results = push.results.map((one) =>
      one.modelId === 'petrel'
        ? { ...one, matchedMetrics: null, pictures: { ...one.pictures, matched: null } }
        : one,
    )
    render(<Page push={{ ...push, results }} />)

    await userEvent.click(quay().getByRole('radio', { name: 'Colour-matched' }))

    expect(sources('The quay at low tide').slice(1)).toEqual([files.matched, files.composite])
    expect(quay().getAllByText('Composite').at(-1)?.className).toBe('pb-mark')
  })

  it('zooms all its pictures to one spot, and back', async () => {
    render(<Page />)
    const scales = () =>
      quay()
        .getAllByRole('img')
        .map((img) => img.parentElement?.style.transform)

    fireEvent.click(
      quay().getByRole('button', { name: 'Zoom in on Petrel on The quay at low tide' }),
    )
    expect(scales()).toEqual(['scale(2)', 'scale(2)', 'scale(2)'])
    await userEvent.click(quay().getByRole('button', { name: 'Zoom out' }))
    expect(scales()).toEqual(['scale(1)', 'scale(1)', 'scale(1)'])
  })

  it('hides its boxes', async () => {
    render(<Page />)
    const boxes = () => caseOf('The quay at low tide').querySelectorAll('.pb-box')
    expect(boxes()).toHaveLength(6)

    await userEvent.click(quay().getByRole('button', { name: 'Boxes' }))

    expect(boxes()).toHaveLength(0)
  })

  it('flickers between the original and the results', () => {
    vi.useFakeTimers()
    render(<Page />)
    const marks = () => quay().queryAllByText('Original').length

    fireEvent.click(quay().getByRole('button', { name: 'Flicker' }))
    const seen = [marks()]
    for (let beat = 0; beat < 2; beat += 1) {
      act(() => {
        vi.advanceTimersByTime(500)
      })
      seen.push(marks())
    }
    expect(seen).toEqual([2, 0, 2])
    fireEvent.click(quay().getByRole('button', { name: 'Flicker' }))
    expect(marks()).toBe(0)
  })

  it('holds the original still for who wants no motion', async () => {
    isStill = true
    render(<Page />)

    await userEvent.click(quay().getByRole('button', { name: 'Show original' }))

    expect(quay().getAllByText('Original')).toHaveLength(2)
  })

  it('offers a picture that did not load again', async () => {
    render(<Page />)
    const [, first] = quay().getAllByRole('img')
    fireEvent.error(first ?? document.body)

    await userEvent.click(quay().getByRole('button', { name: 'Try again' }))

    expect(sources('The quay at low tide')[1]).toBe(`${files.composite}?try=1`)
  })

  it('says what the agent thought, and the word of the owner only in what he pressed', () => {
    render(
      <Page
        each={{
          owner: { verdict: 'pass', note: 'fine by me' },
          agent: { verdict: 'fail', reason: 'A smear' },
        }}
      />,
    )

    expect(quay().getAllByText('The agent: not good')).toHaveLength(2)
    expect(quay().getAllByText('A smear')).toHaveLength(2)
    expect(quay().getAllByRole('button', { name: 'Good', pressed: true })).toHaveLength(2)
    expect(quay().getAllByText('fine by me')).toHaveLength(2)
  })

  it('goes by the checks where nobody looked', () => {
    render(<Page each={{ agent: null }} />)

    expect(quay().getAllByText('The checks: not good')).toHaveLength(2)
  })

  it('says why there is no picture in a few words, and in the machine’s own on a press', async () => {
    render(<Page />)
    const lamp = within(caseOf('The lamp room'))

    expect(lamp.getByText('No picture: the provider refused it')).toBeDefined()
    await userEvent.click(lamp.getByText('What the machine said'))
    expect(lamp.getByText(/Protected Content/).tagName).toBe('PRE')
  })

  it('shows the words a picture is made from, and where they come from', async () => {
    render(<Page start={{ ...START, mode: 'generate' }} />)

    expect(sources('The quay at low tide')).toEqual([files.raw, files.raw])
    expect(quay().getByText('The whole prompt')).toBeDefined()
    expect(quay().getByRole('link', { name: 'By A Keeper' })).toHaveProperty(
      'href',
      'https://prompts.test/harbour',
    )
    expect(quay().queryByRole('button', { name: 'Boxes' })).toBeNull()
  })
})

describe('the owner’s word', () => {
  const petrel = () =>
    within(quay().getByRole('group', { name: 'Your word on Petrel on The quay at low tide' }))
  const run = { caseId: 'v1-r01', modelId: 'petrel', runAt: '2026-12-01T10:00:00.000Z' }

  it('is one press, counts at once, and is taken back by another', async () => {
    const say = vi.fn<Say>(async () => ({ ok: true, value: undefined }))
    render(<Page say={say} />)

    await userEvent.click(petrel().getByRole('button', { name: 'Good' }))
    expect(say).toHaveBeenLastCalledWith(expect.objectContaining(run), {
      verdict: 'pass',
      note: null,
    })
    await userEvent.click(petrel().getByRole('button', { name: 'Good', pressed: true }))
    expect(say).toHaveBeenLastCalledWith(expect.objectContaining(run), {
      verdict: null,
      note: null,
    })
    expect(petrel().queryByRole('button', { pressed: true })).toBeNull()
  })

  it('takes a note, which can be changed and taken away', async () => {
    const say = vi.fn<Say>(async () => ({ ok: true, value: undefined }))
    render(<Page say={say} />)

    await userEvent.click(petrel().getByRole('button', { name: 'Add a note' }))
    await userEvent.type(petrel().getByRole('textbox'), '  a smear {Enter}')
    expect(say).toHaveBeenLastCalledWith(expect.anything(), { verdict: null, note: 'a smear' })

    await userEvent.click(petrel().getByRole('button', { name: 'Change the note' }))
    await userEvent.clear(petrel().getByRole('textbox'))
    await userEvent.click(petrel().getByRole('button', { name: 'Keep' }))
    expect(say).toHaveBeenLastCalledWith(expect.anything(), { verdict: null, note: null })
  })

  it('says why it was not kept, goes back to what was, and keeps what was typed', async () => {
    render(
      <Page
        say={async () => ({
          ok: false,
          status: 409,
          error: { error: 'It ran again meanwhile', code: 'conflict' },
        })}
      />,
    )

    await userEvent.click(petrel().getByRole('button', { name: 'Not good' }))
    expect(quay().getByRole('alert').textContent).toBe('Not kept: It ran again meanwhile')
    expect(petrel().queryByRole('button', { pressed: true })).toBeNull()

    await userEvent.click(petrel().getByRole('button', { name: 'Add a note' }))
    await userEvent.type(petrel().getByRole('textbox'), 'a smear{Enter}')
    expect(petrel().getByRole<HTMLInputElement>('textbox').value).toBe('a smear')
  })
})

describe('the checks behind a number', () => {
  it('open at the one that failed, and are walked by key', async () => {
    render(<Page />)
    await userEvent.click(
      quay().getAllByRole('button', { name: '2 of 3 checks' })[1] ?? document.body,
    )
    const dialog = within(screen.getByRole('dialog'))

    expect(dialog.getByRole('heading').textContent).toBe('2. no lantern, plain wall')
    expect(dialog.getByText('Failed')).toBeDefined()
    expect(dialog.getByText('the lantern by the door')).toBeDefined()
    expect(dialog.getByText('Petrel, Composite')).toBeDefined()

    const press = (key: string) => fireEvent.keyDown(screen.getByRole('dialog'), { key })
    press('ArrowRight')
    expect(dialog.getByRole('heading').textContent).toBe('The rest stays in its place')
    for (let back = 0; back < 3; back += 1) press('ArrowLeft')
    press('a')
    expect(dialog.getByRole('heading').textContent).toBe('Changed outside the boxes')
    await userEvent.click(dialog.getByRole('button', { name: 'Next' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Back' }))
    expect(dialog.getByText('4 of 4')).toBeDefined()

    await userEvent.click(dialog.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('close on Escape', async () => {
    render(<Page />)
    await userEvent.click(
      quay().getAllByRole('button', { name: '2 of 3 checks' })[0] ?? document.body,
    )

    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('the list of cases', () => {
  const titles = () =>
    within(
      screen.getAllByRole('list').find(({ className }) => className === 'pb-cases') ??
        document.body,
    )
      .getAllByRole('heading', { level: 3 })
      .map(({ textContent }) => textContent)

  it('grows by a few at a time', async () => {
    render(<Page />)
    expect(titles()).toHaveLength(4)

    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))

    expect(titles()).toHaveLength(8)
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('reaches as far as the case of a link, and goes there', () => {
    render(<Page start={{ ...START, caseId: 'v1-r06' }} />)

    expect(titles()).toHaveLength(6)
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce()
  })

  it('is another one for other work', async () => {
    render(<Page />)

    await userEvent.click(screen.getByRole('radio', { name: 'Change' }))

    await waitFor(() => expect(quay().getByText('the gull now a tern')).toBeDefined())
  })

  it('says how it is filled while there is none', () => {
    const none: BenchPush = { cases: [], models: [], results: [], decisions: [] }
    render(<Page push={none} chosen={null} />)

    expect(screen.getByText(/No case was brought in yet/)).toBeDefined()
    expect(screen.queryByLabelText('One model')).toBeNull()
  })
})

describe('a zoom', () => {
  it('goes twice, four times and back', () => {
    const twice = nextZoom(WHOLE, 0.2, 0.4)

    expect(twice).toEqual({ scale: 2, x: 0.2, y: 0.4 })
    expect(nextZoom(nextZoom(twice, 0.2, 0.4), 0, 0)).toEqual(WHOLE)
  })

  it('finds the spot under a press on a picture that is zoomed already', () => {
    expect(spotUnder(50, 200, 0.5, 1)).toBe(0.25)
    expect(spotUnder(50, 200, 0.5, 2)).toBe(0.375)
    expect(spotUnder(400, 200, 0.5, 1)).toBe(1)
  })
})
