// The Library's and Explore's search and kinds (information-architecture.md, Library): typing rests a moment before it
// searches, and the filter lives in the address.
import { useEffect, useId, useState } from 'react'
import type { LibraryKind } from '../../../shared/library'

const kinds: ReadonlyArray<{ readonly id: LibraryKind | undefined; readonly label: string }> = [
  { id: undefined, label: 'All' },
  { id: 'picture', label: 'Pictures' },
  { id: 'drawing', label: 'Drawings' },
  { id: 'model', label: '3D' },
  { id: 'song', label: 'Songs' },
  { id: 'sound', label: 'Sounds' },
]

export type Found = {
  readonly kind?: LibraryKind | undefined
  readonly words?: string | undefined
}

/** How long typing rests before the words search. */
const WORDS_SETTLE_MS = 300

export const FindAssets = ({
  label,
  placeholder,
  found,
  onFind,
}: {
  label: string
  placeholder: string
  found: Found
  onFind: (found: Found) => void
}) => {
  const { kind, words: asked } = found
  const [words, setWords] = useState(asked ?? '')
  const searchId = useId()
  const groupName = useId()
  useEffect(() => {
    if (words === (asked ?? '')) return undefined
    const settle = setTimeout(() => onFind({ kind, words: words || undefined }), WORDS_SETTLE_MS)
    return () => clearTimeout(settle)
  }, [words, asked, kind, onFind])
  return (
    <div className="toolbar">
      <label className="visually-hidden" htmlFor={searchId}>
        {label}
      </label>
      <input
        id={searchId}
        className="field search-field"
        type="search"
        placeholder={placeholder}
        value={words}
        onChange={(event) => setWords(event.target.value)}
      />
      <div className="segmented" role="radiogroup" aria-label="Kind">
        {kinds.map((each) => (
          <label key={each.label} className="segment">
            <input
              type="radio"
              name={groupName}
              checked={kind === each.id}
              onChange={() => onFind({ kind: each.id, words: asked })}
            />
            <span>{each.label}</span>
          </label>
        ))}
      </div>
    </div>
  )
}
