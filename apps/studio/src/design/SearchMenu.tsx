// A menu that is searched (DESIGN.md, Search menu): a pill opens a field over a list, which follows what is typed. The
// field keeps the focus while the arrows walk the list; letters that were meant stand out.
import { ChevronDown, Search } from 'lucide-react'
import {
  Fragment,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { findByName } from '../shared/fuzzy'
import './searchMenu.css'

export type Choice = { readonly id: string; readonly name: string }

type Props = {
  /** What is looked for: "Find a game". */
  readonly label: string
  /** What stands open now, for a screen without room for anything else that says so. */
  readonly current: string
  readonly choices: readonly Choice[]
  /** Found only by typing, under a heading of their own. */
  readonly others: { readonly title: string; readonly choices: readonly Choice[] }
  /** Said when nothing fits what was typed. */
  readonly none: string
  readonly onPick: (id: string) => void
}

const SHORTCUT = '/'

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName))

/** Opens by its key, unless somebody types or a dialog lies over the page. */
const useShortcut = (open: () => void) => {
  useEffect(() => {
    const pressed = (event: globalThis.KeyboardEvent) => {
      if (event.key !== SHORTCUT || event.ctrlKey || event.metaKey || event.altKey) return
      if (isTyping(event.target) || document.querySelector('dialog[open], [role="dialog"]')) return
      event.preventDefault()
      open()
    }
    document.addEventListener('keydown', pressed)
    return () => document.removeEventListener('keydown', pressed)
  }, [open])
}

/** Tells of a press or a focus outside `root`, while it is asked. The press still does what it was meant for. */
const useLeaving = (
  root: RefObject<HTMLElement | null>,
  isAsked: boolean,
  onLeave: (isLeft: false) => void,
) => {
  useEffect(() => {
    if (!isAsked) return undefined
    const went = ({ target }: Event) => {
      if (target instanceof Node && !root.current?.contains(target)) onLeave(false)
    }
    document.addEventListener('pointerdown', went)
    document.addEventListener('focusin', went)
    return () => {
      document.removeEventListener('pointerdown', went)
      document.removeEventListener('focusin', went)
    }
  }, [root, isAsked, onLeave])
}

type Run = { readonly start: number; readonly letters: string; readonly isMeant: boolean }

/** The name in runs of letters that were meant and letters between them. */
const runsOf = (name: string, at: ReadonlySet<number>): readonly Run[] =>
  Array.from(name).reduce<readonly Run[]>((runs, letter, place) => {
    const last = runs.at(-1)
    const isMeant = at.has(place)
    return last?.isMeant === isMeant
      ? [...runs.slice(0, -1), { ...last, letters: last.letters + letter }]
      : [...runs, { start: place, letters: letter, isMeant }]
  }, [])

const Name = ({ name, at }: { name: string; at: ReadonlySet<number> }) => (
  <span>
    {runsOf(name, at).map(({ start, letters, isMeant }) =>
      isMeant ? <mark key={start}>{letters}</mark> : <Fragment key={start}>{letters}</Fragment>,
    )}
  </span>
)

const Panel = ({
  label,
  choices,
  others,
  none,
  onPick,
  onClose,
}: Omit<Props, 'current'> & {
  /** Closes, and hands the focus back. */
  onClose: () => void
}) => {
  const id = useId()
  const [typed, setTyped] = useState('')
  const [active, setActive] = useState(0)
  const isSearched = typed.trim() !== ''
  const main = findByName(typed, choices)
  // Without anything else to show, the others are the list.
  const rest = isSearched || choices.length === 0 ? findByName(typed, others.choices) : []
  const listed = [...main, ...rest]
  const optionId = (place: number) => `${id}-${place}`

  const walk = (event: KeyboardEvent) => {
    const last = listed.length - 1
    const to: Partial<Record<string, number>> = {
      ArrowDown: active >= last ? 0 : active + 1,
      ArrowUp: active <= 0 ? last : active - 1,
    }
    const next = to[event.key]
    if (next !== undefined && last >= 0) {
      event.preventDefault()
      setActive(next)
      document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      const picked = listed[active]
      if (picked) onPick(picked.id)
    }
  }

  const option = (choice: (typeof listed)[number], place: number) => (
    // The field holds the focus and walks the options by key.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
    <div
      key={choice.id}
      id={optionId(place)}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an option tag cannot let letters stand out
      role="option"
      aria-selected={place === active}
      className="search-menu-option"
      onPointerMove={() => setActive(place)}
      onClick={() => onPick(choice.id)}
    >
      <Name name={choice.name} at={choice.at} />
    </div>
  )

  return (
    <div className="search-menu-panel">
      <div className="search-menu-field">
        <Search className="inline-icon" aria-hidden="true" />
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- it opens by a press that asks for it
          autoFocus
          role="combobox"
          aria-label={label}
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={id}
          aria-activedescendant={listed[active] ? optionId(active) : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder={label}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value)
            setActive(0)
          }}
          onKeyDown={walk}
        />
      </div>
      {/* A press on the list leaves the focus in the field. */}
      <div
        id={id}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- no tag is a list beside its field
        role="listbox"
        aria-label={label}
        className="search-menu-list"
        tabIndex={-1}
        onMouseDown={(event) => event.preventDefault()}
      >
        {main.map(option)}
        {rest.length > 0 ? (
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a fieldset is no group of a listbox
          <div role="group" aria-labelledby={`${id}-others`}>
            <p className="search-menu-group quiet type-label" id={`${id}-others`}>
              {others.title}
            </p>
            {rest.map((choice, index) => option(choice, main.length + index))}
          </div>
        ) : null}
      </div>
      <output className={listed.length === 0 ? 'search-menu-none quiet' : 'visually-hidden'}>
        {listed.length === 0 ? none : isSearched ? `${listed.length} found` : ''}
      </output>
    </div>
  )
}

export const SearchMenu = ({ label, current, onPick, ...lists }: Props) => {
  const [isOpen, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open] = useState(() => () => setOpen(true))
  const root = useRef<HTMLDivElement>(null)
  useShortcut(open)
  useLeaving(root, isOpen, setOpen)
  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }
  return (
    <div className="search-menu" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="chip search-menu-open"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-keyshortcuts={SHORTCUT}
        onClick={() => setOpen(!isOpen)}
      >
        <Search className="inline-icon" aria-hidden="true" />
        <span className="search-menu-label">{label}</span>
        <span className="search-menu-current">{current}</span>
        <kbd className="search-menu-key" aria-hidden="true">
          {SHORTCUT}
        </kbd>
        <ChevronDown className="inline-icon" aria-hidden="true" />
      </button>
      {isOpen ? (
        <Panel
          {...lists}
          label={label}
          onClose={close}
          onPick={(id) => {
            close()
            onPick(id)
          }}
        />
      ) : null}
    </div>
  )
}
