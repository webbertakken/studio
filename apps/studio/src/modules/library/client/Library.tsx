// Library (information-architecture.md, Library): every finished asset of the team as tiles, found by words and by
// kind, a page at a time; each kind shows by a face of its own, and the selected asset opens a side panel with its
// maker, its facts, the asset itself (a picture, a 3D model in the viewer, a song or a sound to play) and its actions.
// The room takes its light from the picture that shows it.
import { Link } from '@tanstack/react-router'
import { AudioLines, Box, Download, Music, X } from 'lucide-react'
import { type ComponentType, lazy, Suspense, useEffect, useId, useMemo, useState } from 'react'
import { ago } from '../../../client/time'
import { AudioPlayer } from '../../../design/audio/AudioPlayer'
import { Pill } from '../../../design/controls'
import { useRoom } from '../../../design/useRoom'
import type { LibraryItem, LibraryKind, LibraryPage } from '../../../shared/library'
import { projectName } from '../../../shared/projectNames'
import type { WorkerView } from '../../../shared/types/worker'
import type { MeshViewerProps } from '../../make/client/viewer/MeshViewer'
import { SendToReview } from '../../review/client/SendToReview'
import { type LibraryApi, type LibraryFilter, libraryApi } from './libraryApi'

const LazyViewer = lazy(() => import('../../make/client/viewer/MeshViewer'))

const kinds: ReadonlyArray<{ readonly id: LibraryKind | undefined; readonly label: string }> = [
  { id: undefined, label: 'All' },
  { id: 'picture', label: 'Pictures' },
  { id: 'drawing', label: 'Drawings' },
  { id: 'model', label: '3D' },
  { id: 'song', label: 'Songs' },
  { id: 'sound', label: 'Sounds' },
]

/** An asset's name when it has no words of its own. */
const KIND_NAMES: Record<LibraryKind, string> = {
  picture: 'Picture',
  drawing: 'Drawing',
  model: '3D model',
  song: 'Song',
  sound: 'Sound',
}

/** The mark a tile carries for an asset that is not a picture. */
const KIND_MARKS: Record<LibraryKind, string | null> = {
  picture: null,
  drawing: 'SVG',
  model: '3D',
  song: 'Song',
  sound: 'Sound',
}

/** What an asset is called: its title, else what it is. */
export const titleOf = (item: LibraryItem): string => item.title?.trim() || KIND_NAMES[item.kind]

/** Who made it, else where it was made. */
const madeByOf = (item: LibraryItem): string => item.maker?.name ?? projectName(item.project)

const loadModel = async (path: string): Promise<ArrayBuffer> => {
  const response = await fetch(path, { credentials: 'same-origin' })
  if (!response.ok) throw new Error(`the model could not be read (${response.status})`)
  return response.arrayBuffer()
}

/** A tile's face: the picture that shows the asset, else a quiet glyph of its kind. */
const Face = ({ item }: { item: LibraryItem }) => {
  if (item.face) return <img src={item.face} alt="" loading="lazy" width={512} height={512} />
  const Glyph = item.kind === 'sound' ? AudioLines : item.kind === 'song' ? Music : Box
  return (
    <span className="tile-glyph">
      <Glyph aria-hidden="true" />
    </span>
  )
}

/** The asset itself, large: a picture, a 3D model to turn, or a song or sound to play. */
const Shown = ({ item, Viewer }: { item: LibraryItem; Viewer: ComponentType<MeshViewerProps> }) => {
  if (item.kind === 'model')
    return (
      <Suspense
        fallback={
          item.face ? (
            <img className="library-panel-art" src={item.face} alt="" />
          ) : (
            <p className="quiet">Loading the viewer</p>
          )
        }
      >
        <Viewer
          modelPath={item.file}
          loadModel={loadModel}
          label={item.maker ? `3D model by ${item.maker.name}` : '3D model'}
        />
      </Suspense>
    )
  if (item.kind === 'song' || item.kind === 'sound')
    return (
      <>
        {item.face ? <img className="library-panel-art" src={item.face} alt="" /> : null}
        <AudioPlayer src={item.file} title={titleOf(item)} />
      </>
    )
  return <img className="library-panel-art" src={item.file} alt={item.prompt ?? ''} />
}

const Fact = ({ term, value }: { term: string; value: string | null | undefined }) =>
  value ? (
    <>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </>
  ) : null

const Panel = ({
  item,
  filter,
  machineName,
  now,
  Viewer,
}: {
  item: LibraryItem
  filter: LibraryFilter
  machineName: string | undefined
  now: Date
  Viewer: ComponentType<MeshViewerProps>
}) => {
  const titleId = useId()
  return (
    <aside className="library-panel surface" aria-labelledby={titleId}>
      <Link className="library-close" to="/library" search={filter} aria-label="Close">
        <X aria-hidden="true" className="inline-icon" />
      </Link>
      <Shown item={item} Viewer={Viewer} />
      <h2 className="type-title" id={titleId}>
        {titleOf(item)}
      </h2>
      <dl className="facts">
        <Fact term="Prompt" value={item.prompt === item.title ? null : item.prompt} />
        <Fact term="Made by" value={item.maker?.name} />
        <Fact term="Project" value={projectName(item.project)} />
        <Fact term="Model" value={item.model} />
        <Fact term="Machine" value={machineName} />
        <Fact term="Made" value={ago(item.madeAt, now)} />
      </dl>
      <span className="row-actions">
        <SendToReview key={item.id} asset={item.asset} title={titleOf(item)} model={item.model} />
        <a className="pill" data-variant="secondary" href={item.file} download>
          <Download className="pill-icon" aria-hidden="true" />
          <span>Download</span>
        </a>
      </span>
    </aside>
  )
}

/** The selected asset: from the pages shown, else read by its id (a link to one further down). */
const useSelected = (
  selected: string | undefined,
  items: ReadonlyArray<LibraryItem>,
  api: LibraryApi,
): LibraryItem | undefined => {
  const shown = items.find((each) => each.id === selected)
  const [read, setRead] = useState<LibraryItem | undefined>()
  useEffect(() => {
    if (!selected || shown) return undefined
    let current = true
    const readSelected = async () => {
      const result = await api.item(selected)
      if (current) setRead(result.ok ? result.value : undefined)
    }
    void readSelected()
    return () => {
      current = false
    }
  }, [selected, shown, api])
  return shown ?? (read?.id === selected ? read : undefined)
}

type LibraryProps = {
  /** The first page, read by the route for the kind and words in the address. */
  readonly first: LibraryPage
  readonly kind?: LibraryKind | undefined
  readonly words?: string | undefined
  readonly selected: string | undefined
  readonly machines: ReadonlyArray<Pick<WorkerView, 'id' | 'machineName'>>
  /** The Library’s calls; a test hands its own. */
  readonly api?: LibraryApi
  /** Puts a new filter in the address; the route reads its first page. */
  readonly onFilter: (filter: LibraryFilter) => void
  readonly now: Date
  /** The 3D viewer; a test hands one that needs no WebGL. */
  readonly Viewer?: ComponentType<MeshViewerProps>
}

/** How long typing rests before the words search. */
const WORDS_SETTLE_MS = 300

export const Library = ({
  first,
  kind,
  words: askedWords,
  selected,
  machines,
  api = libraryApi,
  onFilter,
  now,
  Viewer = LazyViewer,
}: LibraryProps) => {
  // The pages after the first, for the first they follow: a new filter starts again from its own first page.
  const [shown, setShown] = useState<{ first: LibraryPage; more: ReadonlyArray<LibraryPage> }>({
    first,
    more: [],
  })
  if (shown.first !== first) setShown({ first, more: [] })
  const pages = shown.first === first ? [first, ...shown.more] : [first]
  const [reading, setReading] = useState(false)
  const [unread, setUnread] = useState(false)
  const filter = useMemo<LibraryFilter>(() => ({ kind, words: askedWords }), [kind, askedWords])
  const [words, setWords] = useState(askedWords ?? '')
  const searchId = useId()
  const items = pages.flatMap((page) => page.items)
  const next = pages.at(-1)?.next ?? null
  const chosen = useSelected(selected, items, api)
  useRoom(chosen?.face ?? null)
  const names = new Map(machines.map((machine) => [machine.id, machine.machineName]))

  useEffect(() => {
    if (words === (filter.words ?? '')) return undefined
    const settle = setTimeout(
      () => onFilter({ ...filter, words: words || undefined }),
      WORDS_SETTLE_MS,
    )
    return () => clearTimeout(settle)
  }, [words, filter, onFilter])

  const showMore = async () => {
    if (!next) return
    setReading(true)
    setUnread(false)
    const result = await api.page(filter, next)
    setReading(false)
    if (!result.ok) return setUnread(true)
    const page = result.value
    return setShown((current) =>
      current.first === first ? { first, more: [...current.more, page] } : current,
    )
  }

  return (
    <div className="library" data-open={chosen ? true : undefined}>
      <div className="library-main">
        <div className="toolbar">
          <label className="visually-hidden" htmlFor={searchId}>
            Search the library
          </label>
          <input
            id={searchId}
            className="field search-field"
            type="search"
            placeholder="Search by words, maker or project"
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
          <div className="segmented" role="radiogroup" aria-label="Kind">
            {kinds.map((each) => (
              <label key={each.label} className="segment">
                <input
                  type="radio"
                  name="library-kind"
                  checked={filter.kind === each.id}
                  onChange={() => onFilter({ ...filter, kind: each.id })}
                />
                <span>{each.label}</span>
              </label>
            ))}
          </div>
        </div>
        {items.length === 0 ? (
          <p className="empty-line">
            {filter.kind || filter.words
              ? 'Nothing matches. Clear the search to see everything.'
              : 'Nothing made yet. What the team makes lands here.'}
          </p>
        ) : (
          <ul className="tiles" aria-label="Library">
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  className="tile"
                  data-kind={item.kind}
                  to="/library"
                  search={{ ...filter, item: item.id }}
                  aria-current={item.id === chosen?.id ? 'true' : undefined}
                >
                  <Face item={item} />
                  <span className="tile-words">
                    <span>{titleOf(item)}</span>
                    <span className="quiet type-label">{madeByOf(item)}</span>
                  </span>
                  {KIND_MARKS[item.kind] ? (
                    <span className="tile-mark type-label">{KIND_MARKS[item.kind]}</span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {next ? (
          <div className="library-more">
            <Pill variant="secondary" disabled={reading} onClick={() => void showMore()}>
              Show more
            </Pill>
            <output className="quiet">{unread ? 'The next page could not be read.' : ''}</output>
          </div>
        ) : null}
      </div>
      {chosen ? (
        <Panel
          item={chosen}
          filter={filter}
          machineName={chosen.machine ? names.get(chosen.machine) : undefined}
          now={now}
          Viewer={Viewer}
        />
      ) : null}
    </div>
  )
}
