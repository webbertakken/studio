import { vi } from 'vitest'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import type { CastingCalls } from './castingClient'
import { castingLineOf } from './castingLine.fixture'

const ok = <Value>(value: Value) => ({ ok: true as const, value })

/** A studio that casts nothing by itself: each call answers at once, and a test looks at what was asked. */
export const castingCallsOf = (
  lines: readonly CastingLine[] = [],
  change: Partial<CastingCalls> = {},
  hasJudge = true,
): CastingCalls => {
  const judges = { sound: hasJudge, music: hasJudge }
  let count = 0
  const lineOf = (id: string) => lines.find((one) => one.id === id) ?? castingLineOf({ id })
  return {
    newest: vi.fn<CastingCalls['newest']>(async () =>
      ok({ items: [...lines], judges, nextCursor: null }),
    ),
    of: vi.fn<CastingCalls['of']>(async (moment) =>
      ok({ items: lines.filter((one) => one.moment === moment), judges, nextCursor: null }),
    ),
    progress: vi.fn<CastingCalls['progress']>(async (id) => ok(lineOf(id))),
    whole: vi.fn<CastingCalls['whole']>(async (id) =>
      ok({ ...lineOf(id), brief: '', questions: [], judge: null, passes: [], takes: [] }),
    ),
    begin: vi.fn<CastingCalls['begin']>(async ({ moments }) =>
      ok({ begun: moments.map((moment) => ({ id: `new-${(count += 1)}`, moment })), running: [] }),
    ),
    stop: vi.fn<CastingCalls['stop']>(async (id) =>
      ok({ ...lineOf(id), state: 'stopped' as const }),
    ),
    rescue: vi.fn<CastingCalls['rescue']>(async () => ok({ file: `${'9'.repeat(64)}.wav` })),
    wishes: vi.fn<CastingCalls['wishes']>(async () => ok({ items: [], nextCursor: null })),
    wish: vi.fn<CastingCalls['wish']>(async (words, moment) =>
      ok({
        id: `wish-${(count += 1)}`,
        words,
        moment,
        subject: 'sound',
        madeAt: '2026-12-30T01:00:00.000Z',
      }),
    ),
    takeBack: vi.fn<CastingCalls['takeBack']>(async () => ok(null)),
    refusals: vi.fn<CastingCalls['refusals']>(async () => ok({ items: [], nextCursor: null })),
    refuse: vi.fn<CastingCalls['refuse']>(async () => ok(null)),
    forgive: vi.fn<CastingCalls['forgive']>(async () => ok(null)),
    words: vi.fn<CastingCalls['words']>(async (_moment, { name, prompt }) =>
      ok({ name, prompt: `${prompt} Drier.` }),
    ),
    hearMore: vi.fn<CastingCalls['hearMore']>(async () => ok({ id: 'hearing' })),
    moreHeard: vi.fn<CastingCalls['moreHeard']>(async () =>
      ok({ state: 'hearing', why: null, sounds: [] }),
    ),
    ...change,
  }
}
