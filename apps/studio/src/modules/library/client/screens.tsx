// The Library's and Explore's screens: what each route reads, and how the address moves (information-architecture.md).
import { useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useNow } from '../../../client/time'
import { loadMachines } from '../../generation/client/generationApi'
import { loadTeam } from '../../team/client/teamApi'
import { Explore } from './Explore'
import { type ExploreFilter, exploreSearch, loadWall } from './exploreApi'
import { Library } from './Library'
import { type LibraryFilter, librarySearch, loadLibrary } from './libraryApi'

type Open = { readonly item?: string | undefined }

/**
 * A page of works is read when it is entered or asked something else. Opening a work on it reads nothing again: the
 * reader keeps the pages they grew.
 */
const readOnEntry = ({ cause }: { cause: 'enter' | 'preload' | 'stay' }): boolean =>
  cause !== 'stay'

const loadLibraryScreen = async (filter: LibraryFilter) => {
  const [first, machines] = await Promise.all([loadLibrary(filter), loadMachines(false)])
  return { first, machines: machines.workers }
}

/** What the Library’s route reads, and when. */
export const libraryReads = {
  validateSearch: librarySearch,
  loaderDeps: ({ search: { kind, words } }: { search: LibraryFilter & Open }) => ({ kind, words }),
  loader: ({ deps }: { deps: LibraryFilter }) => loadLibraryScreen(deps),
  shouldReload: readOnEntry,
}

export const LibraryScreen = ({
  data,
  search: { item, ...filter },
}: {
  data: Awaited<ReturnType<typeof loadLibraryScreen>>
  search: LibraryFilter & Open
}) => {
  const navigate = useNavigate()
  return (
    <Library
      first={data.first}
      filter={filter}
      selected={item}
      machines={data.machines}
      onFilter={(next) => void navigate({ to: '/library', search: next, replace: true })}
      now={useNow()}
    />
  )
}

const loadExploreScreen = async (filter: ExploreFilter) => {
  const [first, machines, team] = await Promise.all([
    loadWall(filter),
    loadMachines(false),
    loadTeam(),
  ])
  return { first, machines: machines.workers, people: team.members }
}

/** What Explore’s route reads, and when. */
export const exploreReads = {
  validateSearch: exploreSearch,
  loaderDeps: ({ search: { kind, words, maker } }: { search: ExploreFilter & Open }) => ({
    kind,
    words,
    maker,
  }),
  loader: ({ deps }: { deps: ExploreFilter }) => loadExploreScreen(deps),
  shouldReload: readOnEntry,
}

export const ExploreScreen = ({
  data,
  search: { item, ...filter },
  me,
}: {
  data: Awaited<ReturnType<typeof loadExploreScreen>>
  search: ExploreFilter & Open
  me: string
}) => {
  const navigate = useNavigate()
  const close = useCallback(
    () =>
      void navigate({
        to: '/explore',
        search: ({ item: _closed, ...rest }: ExploreFilter & Open) => rest,
        resetScroll: false,
      }),
    [navigate],
  )
  return (
    <Explore
      first={data.first}
      filter={filter}
      me={me}
      people={data.people}
      machines={data.machines}
      selected={item}
      onFilter={(next) => void navigate({ to: '/explore', search: next, replace: true })}
      onOpen={(id) =>
        void navigate({
          to: '/explore',
          search: { ...filter, item: id },
          replace: true,
          resetScroll: false,
        })
      }
      onClose={close}
      now={useNow()}
    />
  )
}
