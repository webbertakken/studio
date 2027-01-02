// Explore (information-architecture.md, Explore): what everyone on the team made, on one wall. A run of the same thing
// is one stack; the room takes its light from the work under the pointer; a work opens over the wall's edge, with the
// works made together with it, and the wall stays where it is.
import { Link } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'
import { useCallback, useId, useMemo, useState } from 'react'
import { nowPlaying, type NowPlayingStore } from '../../../design/audio/nowPlaying'
import { ShowMore } from '../../../design/ShowMore'
import { useRoom } from '../../../design/useRoom'
import { Bursts, type LibraryBurst, type LibraryBurstPage } from '../../../shared/libraryBursts'
import { type Member, personName } from '../../../shared/team'
import type { WorkerView } from '../../../shared/types/worker'
import { AssetDetails, type AssetViewer } from './AssetDetails'
import { BurstStrip } from './BurstStrip'
import type { DrawSongPicture } from './DrawSongPicture'
import { type ExploreApi, exploreApi, type ExploreFilter } from './exploreApi'
import { FindAssets } from './FindAssets'
import { type DrawModel, keepPosterOf } from './keepPoster'
import { MadeBy, type Person } from './MadeBy'
import { OpenWork } from './OpenWork'
import { usePages } from './usePages'
import { useRenewed } from './useRenewed'
import { useSelected } from './useSelected'
import { Wall } from './Wall'

type ExploreProps = {
  /** The first page, read by the route for the filter in the address. */
  readonly first: LibraryBurstPage
  readonly filter: ExploreFilter
  /** The reader’s id: their own work reads “You”. */
  readonly me: Member['id']
  readonly people: ReadonlyArray<Person>
  readonly machines: ReadonlyArray<Pick<WorkerView, 'id' | 'machineName'>>
  readonly selected: string | undefined
  readonly api?: ExploreApi
  readonly onFilter: (filter: ExploreFilter) => void
  /** Puts another work in the address, in place of the open one. */
  readonly onOpen: (id: string) => void
  /** Takes the open work out of the address. */
  readonly onClose: () => void
  readonly now: Date
  readonly player?: NowPlayingStore
  /** Asks for the picture of a song that has none; a test hands its own. */
  readonly drawSongPicture?: DrawSongPicture
  readonly Viewer?: AssetViewer
}

const emptyWords = (filter: ExploreFilter, people: ReadonlyArray<Person>, me: string): string => {
  if (filter.kind || filter.words) return 'Nothing matches. Clear the search to see everything.'
  const maker = people.find((person) => person.id === filter.maker)
  if (filter.maker === me) return 'Nothing here from you yet.'
  if (maker) return `Nothing here from ${personName(maker)} yet.`
  return 'Nothing made yet. What anyone on the team makes lands here.'
}

const holds = (burst: LibraryBurst, id: string | undefined): boolean =>
  burst.members.some((member) => member.id === id)

export const Explore = ({
  first,
  filter,
  me,
  people,
  machines,
  selected,
  api = exploreApi,
  onFilter,
  onOpen,
  onClose,
  now,
  player = nowPlaying,
  drawSongPicture,
  Viewer,
}: ExploreProps) => {
  const { pages, next, reading, unread, showMore } = usePages(first, (cursor) =>
    api.bursts(filter, cursor),
  )
  const { current, renew } = useRenewed()
  const bursts = useMemo(
    () =>
      pages
        .reduce<ReadonlyArray<LibraryBurst>>((wall, page) => Bursts.join(wall, page.bursts), [])
        .map((burst) => ({ ...burst, lead: current(burst.lead) })),
    [pages, current],
  )
  const leads = useMemo(() => bursts.map((burst) => burst.lead), [bursts])
  const picked = useSelected(selected, leads, api)
  const chosen = picked && current(picked)
  const chosenId = chosen?.id
  const keepDrawn = useCallback(
    async (draw: DrawModel) => {
      const drawn = chosenId ? await keepPosterOf(chosenId, draw, api) : null
      if (drawn) renew(drawn)
    },
    [chosenId, api, renew],
  )
  const together = bursts.find((burst) => holds(burst, chosen?.id))
  const [lit, setLit] = useState<string | null>(null)
  useRoom(chosen?.face ?? lit ?? leads.find((lead) => lead.face)?.face ?? null)
  const titleId = useId()
  const at = together ? bursts.indexOf(together) : -1
  const stepTo = (index: number) => {
    const lead = at < 0 ? undefined : leads[index]
    return lead ? () => onOpen(lead.id) : null
  }
  return (
    <div className="explore">
      <FindAssets
        label="Search everyone’s work"
        placeholder="Search by words, maker, model or project"
        found={filter}
        onFind={(found) => onFilter({ ...filter, ...found })}
      />
      <MadeBy
        people={people}
        me={me}
        maker={filter.maker}
        onMaker={(maker) => onFilter({ ...filter, maker })}
      />
      {bursts.length === 0 ? (
        <p className="empty-line">{emptyWords(filter, people, me)}</p>
      ) : (
        <Wall
          bursts={bursts}
          filter={filter}
          me={me}
          open={together?.lead.id}
          now={now}
          player={player}
          onLight={setLit}
        />
      )}
      {next ? (
        <ShowMore
          reading={reading}
          unread={unread}
          growsFrom={pages.length}
          onMore={() => void showMore()}
        />
      ) : null}
      {chosen ? (
        <OpenWork
          titleId={titleId}
          onNewer={stepTo(at - 1)}
          onOlder={stepTo(at + 1)}
          onClose={onClose}
        >
          <AssetDetails
            item={chosen}
            titleId={titleId}
            me={me}
            machineName={machines.find((machine) => machine.id === chosen.machine)?.machineName}
            now={now}
            strip={
              together && together.members.length > 1 ? (
                <BurstStrip burst={together} filter={filter} current={chosen.id} />
              ) : null
            }
            actions={
              chosen.kind === 'picture' && chosen.prompt ? (
                <Link
                  className="pill"
                  data-variant="primary"
                  to="/"
                  search={{ like: chosen.id }}
                  preload={false}
                >
                  <Sparkles className="pill-icon" aria-hidden="true" />
                  <span>Make one like this</span>
                </Link>
              ) : null
            }
            drawSongPicture={drawSongPicture}
            onDrawn={(draw) => void keepDrawn(draw)}
            Viewer={Viewer}
          />
        </OpenWork>
      ) : null}
    </div>
  )
}
