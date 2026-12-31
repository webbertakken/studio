import { ChevronDown, CloudOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { ReportButton } from '../../reports/client/ReportEntry'
import type { NotSaved } from './choiceKeeper'

/**
 * The head of a game: which one it is, whether what was chosen is saved, its matters with how many moments are settled,
 * and who may open it.
 */

export const TABS = { sounds: 'Sounds', narration: 'Narration', music: 'Music' } as const
export type Tab = keyof typeof TABS

export type TabCount = { readonly tab: Tab; readonly settled: number; readonly of: number }

type Props = {
  readonly name: string
  readonly cover: string | null
  readonly here: Tab
  /** Why a choice does not stand in the studio; null once every one does. */
  readonly unsaved: NotSaved | null
  readonly tabs: readonly TabCount[]
  readonly onTab: (tab: Tab) => void
  readonly onGames: () => void
  readonly access: ReactNode
}

const Unsaved = ({ why, isTriedAgain }: NotSaved) => (
  <>
    <CloudOff aria-hidden />
    <span>
      <b>
        {isTriedAgain ? (
          <>
            Not saved yet<i>, tried again by itself</i>
          </>
        ) : (
          'Not saved'
        )}
      </b>
      <small>{why}</small>
    </span>
  </>
)

export const GameHead = ({ name, cover, here, unsaved, tabs, onTab, onGames, access }: Props) => (
  <header className="app-head">
    <div className="app-first">
      <button type="button" className="app-game" title="Another game" onClick={onGames}>
        {cover === null ? null : <img src={cover} alt="" width={48} height={36} />}
        <h1>{name}</h1>
        <ChevronDown aria-hidden />
      </button>
      <output className="app-unsaved">{unsaved === null ? null : <Unsaved {...unsaved} />}</output>
    </div>
    <div className="app-tabs" role="tablist" aria-label="What is chosen">
      {tabs.map(({ tab, settled, of }) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={tab === here}
          onClick={() => onTab(tab)}
        >
          {TABS[tab]}{' '}
          <small>
            {settled} / {of}
          </small>
        </button>
      ))}
    </div>
    <div className="app-end">
      {access}
      <ReportButton where="phone" />
    </div>
  </header>
)
