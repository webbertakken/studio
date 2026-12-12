/**
 * Test helpers: Brainstorming's views and a fake API that answers from them. Tests only.
 */
import { vi } from 'vitest'
import type {
  BrainstormDetail,
  BrainstormIdea,
  BrainstormPicture,
  BrainstormQuery,
  DirectionView,
  Lens,
  Part,
  PartState,
  PictureStatus,
  QueryView,
} from '../../../../shared/types/brainstorm'
import type { BrainstormApi } from '../brainstormApi'

const part = (state: PartState): Part => ({
  state,
  error: state === 'failed' ? 'wordsUnreadable' : null,
})

export const aQuery = (
  over: Partial<BrainstormQuery> & Pick<BrainstormQuery, 'id'>,
): BrainstormQuery => ({
  brainstormId: 'b1',
  parentId: null,
  kind: 'root',
  title: 'A lively high street',
  text: 'How can a small town make its high street lively again?',
  setIndex: 0,
  position: 0,
  parts: {
    directions: part('done'),
    wide: part('done'),
    deep: part('done'),
    ideas: part('idle'),
    gallery: part('idle'),
  },
  ...over,
})

export const aPicture = (
  over: Partial<BrainstormPicture> & Pick<BrainstormPicture, 'id'>,
): BrainstormPicture => ({
  queryId: 'q1',
  slot: 'wide',
  position: 0,
  direction: 'Night market',
  prompt: 'A night market under strings of bulbs',
  state: 'done',
  error: null,
  imagePath: `/brainstorm/api/pictures/${over.id}/image`,
  saved: false,
  queuedAt: '2026-11-15T12:00:00.000Z',
  ...over,
})

export const anIdea = (
  over: Partial<BrainstormIdea> & Pick<BrainstormIdea, 'id' | 'queryId'>,
): BrainstormIdea => ({
  position: 0,
  title: 'Pop-up shops',
  body: 'Lend empty shops for a month. New makers try the street at little risk.',
  picture: aPicture({
    id: `${over.id}-picture`,
    slot: 'idea',
    queryId: over.queryId,
    direction: 'Pop-up shops',
  }),
  saved: false,
  ...over,
})

const KINDS = ['broaden', 'stepBack', 'deepen', 'deepen'] as const
const TITLES = ['The whole town', 'What is it for?', 'Evening economy', 'Young families']

export const aDirection = (index: number, over: Partial<DirectionView> = {}): DirectionView => {
  const id = `d${index + 1}`
  return {
    ...aQuery({
      id,
      parentId: 'q1',
      kind: KINDS[index % 4] ?? 'deepen',
      title: TITLES[index % 4] ?? 'Next',
      text: `Where next ${index + 1}?`,
      position: index % 4,
      setIndex: Math.floor(index / 4),
      parts: {
        directions: part('idle'),
        wide: part('idle'),
        deep: part('idle'),
        ideas: part('done'),
        gallery: part('idle'),
      },
    }),
    ideas: [0, 1, 2].map((position) =>
      anIdea({
        id: `${id}-i${position}`,
        queryId: id,
        position,
        title: `Idea ${index + 1}.${position + 1}`,
      }),
    ),
    ...over,
  }
}

/** A Gallery's takes: two an angle, named `Angle n`, done. */
export const aTakes = (angles: number): BrainstormPicture[] =>
  Array.from({ length: angles * 2 }, (_, position) =>
    aPicture({
      id: `g${position}`,
      slot: 'gallery',
      position,
      direction: `Angle ${Math.floor(position / 2) + 1}`,
    }),
  )

/** A base query with four directions, their ideas and twelve pictures. */
export const aView = (over: Partial<QueryView> = {}): QueryView => ({
  query: aQuery({ id: 'q1' }),
  trail: [{ id: 'q1', title: 'A lively high street' }],
  directions: [0, 1, 2, 3].map((index) => aDirection(index)),
  typed: [],
  pictures: [
    ...[0, 1, 2, 3, 4, 5].map((position) =>
      aPicture({ id: `w${position}`, position, direction: `Wide ${position + 1}` }),
    ),
    ...[0, 1, 2, 3, 4, 5].map((position) =>
      aPicture({ id: `p${position}`, slot: 'deep', position, direction: `Deep ${position + 1}` }),
    ),
  ],
  gallery: [],
  ...over,
})

export const aDetail = (over: Partial<BrainstormDetail> = {}): BrainstormDetail => ({
  id: 'b1',
  title: 'A lively high street',
  rootQueryId: 'q1',
  focusQueryId: 'q1',
  pictureStyle: 'illustration',
  pictureModelId: null,
  galleryAngles: 16,
  queryCount: 5,
  pins: [],
  saved: [],
  ...over,
})

/** A fake API: every route answers from the given view and detail. */
export const fakeApi = (view: QueryView = aView(), detail: BrainstormDetail = aDetail()) => {
  const api = {
    list: vi.fn(async () => [
      { id: detail.id, title: detail.title, updatedAt: '2026-11-15T12:00:00.000Z' },
    ]),
    start: vi.fn(async () => detail),
    get: vi.fn(async () => detail),
    change: vi.fn(async () => detail),
    remove: vi.fn(async () => undefined),
    focus: vi.fn(async () => ({ superseded: 0 })),
    ask: vi.fn(async () => aQuery({ id: 't1', kind: 'typed', parentId: 'q1' })),
    view: vi.fn(async () => view),
    pictureStatuses: vi.fn(async (): Promise<ReadonlyArray<PictureStatus>> => []),
    writeDirections: vi.fn(async () => ({
      state: 'done' as const,
      directions: view.directions.map(({ ideas: _ideas, ...direction }) => direction),
    })),
    moreDirections: vi.fn(async () => []),
    writePictures: vi.fn(async (_queryId: string, lens: Lens) => ({
      state: 'done' as const,
      pictures: view.pictures.filter((picture) => picture.slot === lens),
    })),
    shuffle: vi.fn(async () => []),
    writeAngles: vi.fn(async (_queryId: string, angles: number) => ({
      state: 'done' as const,
      pictures: aTakes(angles),
    })),
    writeIdeas: vi.fn(async (queryId: string) => ({
      state: 'done' as const,
      ideas: view.directions.find((direction) => direction.id === queryId)?.ideas ?? [],
    })),
    ideas: vi.fn(async () => []),
    retryPicture: vi.fn(async () => aPicture({ id: 'w0', state: 'queued' })),
    pin: vi.fn(async () => ({
      id: 'n1',
      queryId: 'q1',
      view: 'map' as const,
      text: 't',
      directionTitles: [],
    })),
    unpin: vi.fn(async () => undefined),
    save: vi.fn(async () => ({
      id: 's1',
      kind: 'picture' as const,
      picture: aPicture({ id: 'w0' }),
    })),
    unsave: vi.fn(async () => undefined),
    models: vi.fn(async () => ({
      models: [{ id: 'flux2-klein-4b', displayName: 'FLUX.2 klein 4B' }],
      defaultModelId: 'flux2-klein-4b',
    })),
    budget: vi.fn(async () => ({ day: '2026-11-15', spentNeurons: 900, budgetNeurons: 9000 })),
    warm: vi.fn(async () => 0),
  } satisfies BrainstormApi
  return api
}
