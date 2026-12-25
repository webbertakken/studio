import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

/** The head of a game: which one it is, its matters with how many moments are settled, and who may open it. */

export const TABS = { sounds: 'Sounds', narration: 'Narration' } as const
export type Tab = keyof typeof TABS

export type TabCount = { readonly tab: Tab; readonly settled: number; readonly of: number }

type Props = {
  readonly name: string
  readonly cover: string | null
  readonly here: Tab
  readonly tabs: readonly TabCount[]
  readonly onTab: (tab: Tab) => void
  readonly onGames: () => void
  readonly access: ReactNode
}

export const GameHead = ({ name, cover, here, tabs, onTab, onGames, access }: Props) => (
  <header className="app-head">
    <div className="app-first">
      <button type="button" className="app-game" title="Another game" onClick={onGames}>
        {cover === null ? null : <img src={cover} alt="" width={48} height={36} />}
        <h1>{name}</h1>
        <ChevronDown aria-hidden />
      </button>
    </div>
    <div className="app-tabs" role="tablist" aria-label="What is chosen">
      {tabs.map(({ tab, settled, of }) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={tab === here}
          onClick={() => {
            if (tab !== here) onTab(tab)
          }}
        >
          {TABS[tab]}{' '}
          <small>
            {settled} / {of}
          </small>
        </button>
      ))}
    </div>
    {access}
  </header>
)
