import { Download, RotateCcw, Send, Star, X } from 'lucide-react'

import { assets, people } from '../data'
import { isStage, useOption } from '../options'
import { Art, Button, PersonName, StatusWord, WallLabel } from '../parts'
import { WorkTile } from './stage'

const kinds = ['All', 'Pictures', 'SVG', 'Sounds']
const toggles = ['Mine', 'Favourites', 'Waiting for review', 'Sent to Minis']

const selected = assets.find((asset) => asset.art === 'fox')

export const Library = () => {
  const option = useOption()
  return (
    <div className="library">
      <div className="library-tools">
        <label className="search-field">
          <span className="visually-hidden">Search the library</span>
          <input placeholder="Search prompts, people, models" />
        </label>
        <div className="filter-row">
          <div className="segmented" role="group" aria-label="Kind">
            {kinds.map((kind) => (
              <button key={kind} type="button" className="segment" aria-pressed={kind === 'All'}>
                {kind}
              </button>
            ))}
          </div>
          <div className="chips" role="group" aria-label="Only show">
            {toggles.map((toggle) => (
              <button key={toggle} type="button" className="chip" aria-pressed={toggle === 'Mine'}>
                {toggle}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="library-body">
        <ul className={isStage(option) ? 'grid grid-stage' : 'grid'} aria-label="Everything, newest first">
          {assets.map((asset) =>
            isStage(option) ? (
              <li key={asset.id}>
                <WorkTile asset={asset} selected={asset.id === selected?.id} />
              </li>
            ) : (
            <li key={asset.id}>
              <button type="button" className="tile" aria-pressed={asset.id === selected?.id} aria-describedby={`tile-meta-${asset.id}`}>
                <Art name={asset.art} alt="" />
                <span className="tile-name">{asset.title}</span>
                <span className="tile-meta" id={`tile-meta-${asset.id}`}>
                  {option === 'a' ? `No. ${asset.accession} · ` : ''}
                  {option === 'b' ? null : `${people[asset.who].name} · `}
                  {option === 'b' ? <PersonName who={asset.who} /> : null}
                  <StatusWord status={asset.status} />
                </span>
                {asset.favourite ? <Star className="tile-favourite" aria-label="Favourite" /> : null}
              </button>
            </li>
            ),
          )}
        </ul>
        {selected ? (
          <aside className="panel" aria-labelledby="panel-title">
            <div className={option === 'a' || option === 'g' ? 'panel-head panel-head-bare' : 'panel-head'}>
              <h2 id="panel-title" className={option === 'a' || option === 'g' ? 'visually-hidden' : undefined}>
                {selected.title}
              </h2>
              <button type="button" className="icon-button" aria-label="Close">
                <X aria-hidden="true" />
              </button>
            </div>
            <Art name={selected.art} alt={selected.title} className="panel-art" />
            {option === 'a' || option === 'g' ? (
              <WallLabel asset={selected} full />
            ) : (
              <dl className="details">
                <div>
                  <dt>Made by</dt>
                  <dd>
                    <PersonName who={selected.who} />, {selected.made.toLowerCase()}
                  </dd>
                </div>
                <div>
                  <dt>Model</dt>
                  <dd>
                    {selected.model} on {selected.machine}
                  </dd>
                </div>
                <div>
                  <dt>Versions</dt>
                  <dd>{selected.versions}</dd>
                </div>
                <div>
                  <dt>Sent to</dt>
                  <dd>{selected.delivered ?? 'Nowhere yet'}</dd>
                </div>
              </dl>
            )}
            <div className="panel-actions">
              <Button variant="primary" icon={RotateCcw}>
                Use as start
              </Button>
              <Button icon={Send}>Send again</Button>
              <Button variant="quiet" icon={Download}>
                Download
              </Button>
            </div>
            <p className="panel-prompt">
              <span className="muted">Prompt</span> Fox in autumn colours, sticker style, layered flat shapes, white outline
            </p>
          </aside>
        ) : null}
      </div>
    </div>
  )
}
