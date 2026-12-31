// Rules: docs/specs/010-audition/castings.md, The brief; Music.
import { describe, expect, it } from 'vitest'
import { harbour, readSheet, storm } from '../audition/harbourLights.fixture'
import { SongPrompt } from '../audition/songPrompt'
import { JudgeWeights } from '../listening/judgeWeights'
import type { MeasuredTake } from '../types/audioJudge'
import { heardTake, printOf } from '../types/hearing.fixture'
import { CastingWords } from './castingApi'
import { CastingVerdict } from './castingVerdict'
import { CastingWork } from './castingWork'
import { MusicBrief } from './musicBrief'
import { SongGate } from './songGate'
import { SongWriter } from './songWriter'

const briefOf = (since: Parameters<typeof MusicBrief.of>[2] = {}, place: object = {}) => {
  const sheet = readSheet({ moments: [{ ...storm, ...place }, harbour] })
  const [moment] = sheet.moments
  const brief = moment === undefined ? null : MusicBrief.of(sheet, moment, since)
  if (brief === null) throw new Error('no music')
  return brief
}
/** What a writer answers: lines of text. */
const answer = (...lines: readonly string[]) => lines.join('\n')
const texts = (count: number, words: string) =>
  Array.from({ length: count }, (_, index) => `${words} ${index + 1}`)

describe('the brief of a place with music', () => {
  it('says its theme, its setting, how long it is heard and what it follows', () => {
    const words = MusicBrief.words(
      briefOf(
        {},
        {
          music: {
            ...storm.music,
            theme: 'Low brass and rain',
            setting: 'Thunder, and a narrator who shouts',
          },
        },
      ),
    )

    expect(words).toContain('The place: The storm. From the first thunder')
    expect(words).toContain('The theme: Low brass and rain')
    expect(words).toContain('What goes on while it plays: Thunder, and a narrator who shouts')
    expect(words).toContain('for 90 seconds on end, and it comes round again and again')
    expect(words).toContain('It follows the music of: The harbour at night.')
    expect(words).toContain('never a tune that asks for attention')
  })

  it.each([
    ['a loop as long as it is heard', { usual: 90 }, true, 90],
    ['a short loop of a minute, as it would tire', { usual: 20 }, true, 60],
    ['a long loop of three minutes, as it comes round', { usual: 1_200 }, true, 180],
    ['a song that plays once to its latest end', { usual: 90, most: 160 }, false, 160],
    ['no song longer than a judge hears', { usual: 900 }, false, 280],
  ])('asks for %s', (_, lasts, loop, seconds) => {
    expect(MusicBrief.askedSeconds({ lasts, loop })).toBe(seconds)
  })
})

describe('the words a song is made from', () => {
  it('ask for an atmosphere, and for a loop to stay the same, which nobody reads twice', () => {
    const once = SongPrompt.tagged('Soft brass, far back', { loop: false })
    const loop = SongPrompt.tagged(once, { loop: true })

    expect(once).toMatch(/^Soft brass, far back\. Instrumental, without vocals\./)
    expect(once).not.toContain('without an intro')
    expect(loop).toContain('without an intro, an outro or a fade')
    expect(loop.match(/Instrumental/gu)).toHaveLength(1)
    expect(SongPrompt.bare(loop)).toBe('Soft brass, far back.')
  })
})

describe('songs he turned down', () => {
  const askOf = (since: Parameters<typeof briefOf>[0]) =>
    SongWriter.ideas(briefOf(since)).messages.at(-1)?.content ?? ''
  const brass = SongPrompt.tagged('Low brass at 60 beats a minute', { loop: true })
  const not = (name: string, prompt?: string) => ({ name, why: 'not this one', prompt })

  it('have the writer read the words they were made from, each once, and write other ones', () => {
    const asked = askOf({
      refused: [not('Swell', brass), not('Swell 2', brass), not('Hum', 'A soft hum')],
    })

    expect(asked).toContain('Write none that is like these')
    expect(asked.match(/Low brass at 60 beats a minute/gu)).toHaveLength(1)
    expect(asked).toContain('- A soft hum')
    expect(asked).not.toContain('Instrumental, without vocals')
  })

  it('leave the ask as it is when their words are not known, or when there are none', () => {
    expect(askOf({ refused: [not('Swell')] })).not.toContain('Write none that is like these')
    expect(askOf({})).not.toContain('Write none that is like these')
  })

  it('are the newest six, however many there were', () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      not(`Song ${index}`, `Words number ${index}`),
    )
    const asked = askOf({ refused: many })

    expect(asked).not.toContain('Words number 2')
    expect(asked).toContain('Words number 3')
    expect(asked).toContain('Words number 8')
  })
})

describe('the writer of songs', () => {
  it('has ten questions: seven of its own, and three that keep a song behind its game', () => {
    const asked = SongWriter.questions(briefOf()).read(
      answer(
        ...texts(6, 'YES: Is it calm').map((line) => `${line}?`),
        'NO: Is it bright?',
        'SONG: soft brass, far back',
      ),
    )

    expect(asked.ok && asked.value.questions).toHaveLength(10)
    const always = asked.ok ? asked.value.questions.slice(7) : []
    expect(always.map(({ id, wants }) => `${id} ${wants}`)).toEqual(['q8 yes', 'q9 no', 'q10 no'])
    expect(always.map(({ ask }) => ask).join(' ')).toMatch(/background.*melody.*voice/u)
  })

  it('writes four ideas apart, each marked as an atmosphere', () => {
    const { read } = SongWriter.ideas(briefOf())
    const ideas = texts(4, '').map(
      (_, at) => `${at + 1} | Rain ${at + 1} | Soft brass chords, held far back in a hall.`,
    )

    const written = read(answer(...ideas))

    expect(written.ok && written.value).toHaveLength(4)
    expect(written.ok && written.value[0]?.prompt).toContain('stays in the background')
    expect(read(answer(...ideas.slice(2))).ok).toBe(false)
  })

  it('changes the words of the song in hand by a wish, and reads them without the marks', () => {
    const from = { name: 'Rain', prompt: SongPrompt.tagged('Soft brass chords', { loop: true }) }

    const { messages } = SongWriter.changing(briefOf(), from, 'no drums')

    expect(messages[1]?.content).toContain('asked for with: "Soft brass chords."')
    expect(messages[1]?.content).toContain('He wishes: no drums')
  })
})

/** What a small model answered of a song that was to be slow and to begin softly. */
const OF_A_SONG = `1 | Slow, warm acoustic at 60 beats a minute | Slow, warm acoustic at 52 beats a minute, each chord held for two bars
2 | A soft, dry guitar strums two chords close by | A soft, dry guitar, low and muffled, strums two chords close by, coming in one by one
NAME: Pier Lights`

describe('a song written anew', () => {
  it('has what was missed changed, and all the rest as it was', () => {
    const heard = {
      id: '1a',
      name: 'Pier Lights',
      prompt:
        'Slow, warm acoustic at 60 beats a minute, quiet and steady. A soft, dry guitar strums two chords close by in a small room, and a muted accordion holds chords further back.',
      keep: ['Is it a small room? Yes.'],
      repair: ['Is it slow? Yes.', 'Does it begin softly? Yes.'],
      notes: [],
    }

    const one = SongWriter.rewriting(briefOf(), heard).read(OF_A_SONG)

    expect(one.ok && SongPrompt.bare(one.value.prompt)).toBe(
      'Slow, warm acoustic at 52 beats a minute, each chord held for two bars, quiet and steady. A soft, dry guitar, low and muffled, strums two chords close by, coming in one by one in a small room, and a muted accordion holds chords further back.',
    )
  })
})

describe('the gate of songs', () => {
  const measured = (change: Partial<MeasuredTake> = {}, seam = 3): MeasuredTake => ({
    seconds: 180,
    loudness: -16,
    peak: -0.5,
    clipped: 0,
    startsAt: 0,
    endsUnder: 60,
    highUnder: 20,
    music: { bpm: 112.4, key: 'A minor', loudest: -13, softest: -22, seam, shape: null },
    ...change,
  })
  const loop = { seconds: 180, loop: true }
  const once = { seconds: 180, loop: false }

  it('lets a loop end in the midst of it, and a song fade out', () => {
    expect(SongGate.faultOf(measured({ endsUnder: 8 }), loop)).toBeNull()
    expect(SongGate.faultOf(measured({}, 60), once)).toBeNull()
  })

  it.each([
    ['silent', measured({ loudness: -60 }), loop],
    ['clipped', measured({ clipped: 0.01 }), loop],
    ['too short', measured({ seconds: 130 }), once],
    ['too long', measured({ seconds: 230 }), once],
    ['too long', measured({ seconds: 291 }), { seconds: 280, loop: false }],
    ['it breaks off at its end', measured({ endsUnder: 20 }), once],
    ['its loop jumps', measured({}, 45), loop],
  ])('says %s', (fault, take, cue) => {
    expect(SongGate.faultOf(take, cue)).toBe(fault)
  })

  it('asks no length and no loop of a song that nobody asked for here', () => {
    expect(SongGate.faultOf(measured({ seconds: 88 }, 45), null)).toBeNull()
    expect(SongGate.faultOf(measured({ seconds: 291 }), null)).toBe('too long')
    expect(SongGate.faultOf(measured({ loudness: -60 }), null)).toBe('silent')
  })

  it('has what a musician would say of a song: its pace and its key, as far as they are clear', () => {
    const { music } = measured()
    const without = (change: object) => measured({ music: music && { ...music, ...change } })

    expect(CastingWords.about(measured())).toBe('112 beats a minute · A minor')
    expect(CastingWords.about(without({ bpm: null }))).toBe('A minor')
    expect(CastingWords.about(without({ bpm: null, key: null }))).toBeNull()
    expect(CastingWords.about(null)).toBeNull()
  })
})

describe('the verdict on songs', () => {
  const questions = [{ id: 'q1', ask: 'Is it calm?', wants: 'yes' as const }]
  const work = CastingWork.begin(
    { ...CastingWork.none, questions },
    'music',
    ['Rain', 'Brass', 'Tide', 'Fog'].map((name) => ({
      name,
      prompt: SongPrompt.tagged(name, { loop: true }),
      from: null,
    })),
  )
  const takes = CastingWork.takesOf(work.passes[0] ?? never()).map((id, index) => {
    const { id: _, ...heard } = heardTake(id, { q1: 0.7 + index / 100 })
    const print = printOf((at) => Math.round(127 * Math.sin((at + 1) * (index + 2) * 12.9898)))
    return {
      id,
      idea: id.slice(0, 2),
      file: `${id}.mp3`,
      heard: { ...heard, likeness: 0.35, print },
    }
  })
  const heard = {
    subject: 'music' as const,
    work,
    takes,
    weights: JudgeWeights.of(null, 'music'),
    pooled: new Set<string>(),
  }

  it('holds eight, and has the best idea and the best by its worst question go on, unmarked', () => {
    const { result, goOn } = CastingVerdict.afterHearing(heard, CastingVerdict.none)

    expect(result.shortlist).toHaveLength(8)
    expect(goOn).toHaveLength(2)
    expect(goOn[0]?.prompt).toBe('Fog.')
  })

  it('goes on to the third pass though the second lifted nothing', () => {
    const first = CastingVerdict.afterHearing(heard, CastingVerdict.none)
    const second = CastingWork.begin(
      work,
      'music',
      first.goOn.map(({ id, name, prompt }) => ({ name, prompt, from: id })),
    )

    const after = CastingVerdict.afterHearing({ ...heard, work: second }, first.result)

    expect(after.goOn).toHaveLength(2)
  })
})

const never = (): never => {
  throw new Error('nothing there')
}
