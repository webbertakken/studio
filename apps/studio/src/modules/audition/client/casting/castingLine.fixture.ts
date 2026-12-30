import type { CastingLine } from '../../../../shared/casting/castingApi'

/** Castings of Harbour Lights, a game that does not exist, as the studio answers them. */

export const fileOf = (index: number) => `${String(index).padStart(64, 'c')}.wav`

const NAMES = [
  'Rope on wood',
  'Hull nudge',
  'Tyre squeak',
  'Plank knock',
  'Chain slack',
  'Water slap',
  'Bollard thud',
  'Wet hawser',
  'Fender sigh',
  'Gangway clack',
] as const

type Listed = CastingLine['shortlist'][number]

export const listedOf = (rank: number, change: Partial<Listed> = {}): Listed => ({
  take: `1${'abcdefgh'.charAt(rank % 8)}-${(rank % 6) + 1}`,
  file: fileOf(rank),
  rank,
  fit: 1 - rank / 25,
  best: [{ ask: 'Is it one single sound?', wants: 'yes' }],
  worst: { ask: 'Is there a voice?', wants: 'no' },
  heard: `A wet rope, ${rank}.`,
  change: 'Less water at the end',
  name: NAMES[(rank - 1) % NAMES.length] ?? 'Rope on wood',
  prompt: `A wet rope thrown on planks, ${rank}. TrackType: SFX`,
  idea: '1a',
  ...change,
})

export const castingLineOf = (change: Partial<CastingLine> = {}): CastingLine => ({
  id: 'casting',
  moment: 'boat.docks',
  subject: 'sound',
  state: 'done',
  says: '10 sounds of 24 that were good enough',
  waits: null,
  why: null,
  wishes: [],
  secondsLeft: null,
  made: 72,
  good: 24,
  inFront: 10,
  shortlist: Array.from({ length: 10 }, (_, index) => listedOf(index + 1)),
  suggests: ['Less water at the end'],
  startedAt: '2026-12-30T01:00:00.000Z',
  endedAt: '2026-12-30T01:09:00.000Z',
  ...change,
})
