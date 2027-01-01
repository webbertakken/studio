// What an open work is called (information-architecture.md, Make: a work open): the first clause of its words, with the
// whole prompt of the version in focus one press away.
import type { PlaygroundImage } from '../../../shared/types/playground'
import { clauseOf } from '../../library/client/assets'
import { titleOf, type Work } from './thread'

export const WorkTitle = ({
  id,
  work,
  version,
  facts,
}: {
  id: string
  work: Work
  version: PlaygroundImage
  facts: string
}) => {
  const title = clauseOf(titleOf(work))
  return (
    <div className="stage-title">
      <h2 className="type-title" id={id}>
        {title}
      </h2>
      <p className="quiet type-label">{facts}</p>
      {version.prompt && version.prompt !== title ? (
        <details className="long-words">
          <summary className="text-link type-label">Prompt</summary>
          <p>{version.prompt}</p>
        </details>
      ) : null}
    </div>
  )
}
