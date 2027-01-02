import { Link } from '@tanstack/react-router'
import { Sparkles, X } from 'lucide-react'
import { useCallback, useId, useRef } from 'react'
// Library (information-architecture.md, Library): everything the reader made as tiles, newest first, found by words and
// by kind, a page at a time; the open asset shows in a side panel. The room takes its light from the picture that shows
// it. Everyone's work is in Explore.
import { inView } from '../../../client/inView'
import { ago } from '../../../client/time'
import { ShowMore } from '../../../design/ShowMore'
import { useRoom } from '../../../design/useRoom'
import type { LibraryItem, LibraryPage } from '../../../shared/library'
import type { WorkerView } from '../../../shared/types/worker'
import { makeSearchOf } from '../../make/client/address'
import { AssetDetails, type AssetViewer } from './AssetDetails'
import { Face, KindMark, titleOf } from './assets'
import { FindAssets } from './FindAssets'
import { type DrawModel, keepPosterOf } from './keepPoster'
import { type LibraryApi, type LibraryFilter, libraryApi } from './libraryApi'
import { usePages } from './usePages'
import { useRenewed } from './useRenewed'
import { useSelected } from './useSelected'

type LibraryProps = {
  /** The first page, read by the route for the filter in the address. */
  readonly first: LibraryPage
  readonly filter: LibraryFilter
  readonly selected: string | undefined
  readonly machines: ReadonlyArray<Pick<WorkerView, 'id' | 'machineName'>>
  /** The Library’s calls; a test hands its own. */
  readonly api?: LibraryApi
  /** Puts a new filter in the address; the route reads its first page. */
  readonly onFilter: (filter: LibraryFilter) => void
  readonly now: Date
  /** The 3D viewer; a test hands one that needs no WebGL. */
  readonly Viewer?: AssetViewer
}

/** Goes on with a picture, a drawing or a 3D model where it was made; a sound and a song have no stage there. */
const OpenInMake = ({ item }: { item: LibraryItem }) => {
  const search = makeSearchOf(item)
  return search?.v || search?.run ? (
    <Link className="pill" data-variant="secondary" to="/" search={search}>
      <Sparkles className="pill-icon" aria-hidden="true" />
      <span>Open in Make</span>
    </Link>
  ) : null
}

export const Library = ({
  first,
  filter,
  selected,
  machines,
  api = libraryApi,
  onFilter,
  now,
  Viewer,
}: LibraryProps) => {
  const { pages, next, reading, unread, showMore } = usePages(first, (cursor) =>
    api.page(filter, cursor),
  )
  const { current, renew } = useRenewed()
  const items = pages.flatMap((page) => page.items.map(current))
  const picked = useSelected(selected, items, api)
  const chosen = picked && current(picked)
  const chosenId = chosen?.id
  const keepDrawn = useCallback(
    async (draw: DrawModel) => {
      const drawn = chosenId ? await keepPosterOf(chosenId, draw, api) : null
      if (drawn) renew(drawn)
    },
    [chosenId, api, renew],
  )
  useRoom(chosen?.face ?? null)
  const titleId = useId()
  const tiles = useRef<HTMLUListElement>(null)
  const focusTile = (id: string) =>
    tiles.current?.children[items.findIndex((item) => item.id === id)]
      ?.querySelector('a')
      ?.focus({ preventScroll: true })
  return (
    <div className="library" data-open={chosen ? true : undefined}>
      <div className="library-main">
        <FindAssets
          label="Search the library"
          placeholder="Search by words, model or project"
          found={filter}
          onFind={onFilter}
        />
        {items.length === 0 ? (
          <p className="empty-line">
            {filter.kind || filter.words ? (
              'Nothing matches. Clear the search to see everything.'
            ) : (
              <>
                Nothing made yet. What you make lands here; see what the team made in{' '}
                <Link className="text-link" to="/explore">
                  Explore
                </Link>
                .
              </>
            )}
          </p>
        ) : (
          <ul className="tiles" aria-label="Library" ref={tiles}>
            {items.map((item) => (
              <li key={item.id} {...inView('Asset', item.id)}>
                <Link
                  className="tile"
                  to="/library"
                  search={{ ...filter, item: item.id }}
                  preload={false}
                  resetScroll={false}
                  aria-current={item.id === chosen?.id ? 'true' : undefined}
                >
                  <Face item={item} />
                  <span className="tile-words">
                    <span>{titleOf(item)}</span>
                    <span className="quiet type-label">{ago(item.madeAt, now)}</span>
                  </span>
                  <KindMark kind={item.kind} />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {next ? (
          <ShowMore
            reading={reading}
            unread={unread}
            growsFrom={pages.length}
            onMore={() => void showMore()}
          />
        ) : null}
      </div>
      {chosen ? (
        <aside className="library-panel surface" aria-labelledby={titleId}>
          <Link
            className="library-close"
            to="/library"
            search={filter}
            preload={false}
            resetScroll={false}
            aria-label="Close"
            onClick={() => focusTile(chosen.id)}
          >
            <X aria-hidden="true" className="inline-icon" />
          </Link>
          <AssetDetails
            item={chosen}
            titleId={titleId}
            machineName={machines.find((machine) => machine.id === chosen.machine)?.machineName}
            now={now}
            actions={<OpenInMake item={chosen} />}
            onDrawn={(draw) => void keepDrawn(draw)}
            Viewer={Viewer}
          />
        </aside>
      ) : null}
    </div>
  )
}
