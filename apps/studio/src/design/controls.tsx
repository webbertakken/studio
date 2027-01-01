// Controls of the lit room (DESIGN.md, Components). Every control is a pill; the primary pill is
// the one action that runs work and carries its price and wait inside its label.
import type { LucideIcon } from 'lucide-react'
import {
  type ButtonHTMLAttributes,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useId,
  useState,
} from 'react'

type PillVariant = 'primary' | 'secondary' | 'quiet'

type PillProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> & {
  readonly variant?: PillVariant
  readonly icon?: LucideIcon
  readonly meta?: string
}

/** A browser presses a button again and again while Enter is held; a held key is one press. */
const pressOnce = (event: KeyboardEvent) => {
  if (event.repeat && event.key === 'Enter') event.preventDefault()
}

export const Pill = ({
  variant = 'secondary',
  icon: Icon,
  meta,
  children,
  type = 'button',
  ...rest
}: PillProps) => (
  <button onKeyDown={pressOnce} {...rest} type={type} className="pill" data-variant={variant}>
    {Icon ? <Icon className="pill-icon" aria-hidden="true" /> : null}
    <span>{children}</span>
    {meta ? (
      <>
        {' '}
        <span className="pill-meta">{meta}</span>
      </>
    ) : null}
  </button>
)

/** Copies `text`, and says that it did or that the browser refused. */
export const CopyPill = ({
  text,
  variant,
  children,
}: {
  readonly text: string
  readonly variant?: PillVariant
  readonly children: ReactNode
}) => {
  const [last, setLast] = useState<
    { readonly text: string; readonly copied: boolean } | undefined
  >()
  const outcome = last?.text === text ? last : undefined
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setLast({ text, copied: true }),
      () => setLast({ text, copied: false }),
    )
  return (
    <>
      <Pill {...(variant ? { variant } : {})} onClick={() => void copy()}>
        {outcome?.copied ? 'Copied' : children}
      </Pill>
      {outcome?.copied === false ? (
        <span className="row-refusal" role="alert">
          The browser did not let it be copied. Select it and copy it by hand.
        </span>
      ) : null}
    </>
  )
}

type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type'> & {
  readonly icon?: LucideIcon
}

export const Chip = ({ icon: Icon, children, ...rest }: ChipProps) => (
  <button {...rest} type="button" className="chip">
    {Icon ? <Icon className="inline-icon" aria-hidden="true" /> : null}
    <span>{children}</span>
  </button>
)

export type RunState = 'running' | 'waiting' | 'done' | 'failed'

const runStateWords: Record<RunState, string> = {
  running: 'Running',
  waiting: 'Waiting',
  done: 'Done',
  failed: 'Failed',
}

export const StateWord = ({ state, children }: { state: RunState; children?: ReactNode }) => (
  <span className="state-word" data-state={state}>
    <span className="state-mark" aria-hidden="true" />
    {children ?? runStateWords[state]}
  </span>
)

export const SectionHeading = ({
  id,
  children,
  action,
}: {
  id: string
  children: ReactNode
  action?: ReactNode
}) => (
  <div className="section-heading">
    <h2 className="type-title" id={id}>
      {children}
    </h2>
    {action}
  </div>
)

export type ComposerRefusal = { readonly message: string; readonly recovery?: ReactNode }

type ComposerProps = {
  readonly placeholder: string
  readonly action: string
  /** The price and the wait, said before the press (PRODUCT.md, principles). */
  readonly meta: string
  readonly chips?: ReactNode
  /** What a chip opened (a run's options), drawn between the prompt and the bar. */
  readonly panel?: ReactNode
  readonly refusal?: ComposerRefusal | undefined
  /** The words already in the field when it opens. */
  readonly startWith?: string | undefined
  /** The field, for a press that hands it the focus. */
  readonly promptRef?: Ref<HTMLTextAreaElement>
  /** The prompt as it is typed, for a composer whose options follow its words. */
  readonly onPrompt?: (prompt: string) => void
  /** Answers whether the prompt was taken; a taken prompt clears the field. */
  readonly onSubmit: (prompt: string) => void | Promise<boolean>
}

export const Composer = ({
  placeholder,
  action,
  meta,
  chips,
  panel,
  refusal,
  startWith = '',
  promptRef,
  onPrompt,
  onSubmit,
}: ComposerProps) => {
  const promptId = useId()
  const refusalId = useId()
  const [prompt, setPrompt] = useState(startWith)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = prompt.trim()
    if (!trimmed || busy) return
    setBusy(true)
    const taken = await onSubmit(trimmed)
    setBusy(false)
    if (taken === true) {
      setPrompt('')
      onPrompt?.('')
    }
  }
  return (
    <form className="composer" onSubmit={(event) => void submit(event)}>
      <label className="visually-hidden" htmlFor={promptId}>
        Prompt
      </label>
      <textarea
        id={promptId}
        ref={promptRef}
        className="composer-prompt"
        rows={1}
        placeholder={placeholder}
        value={prompt}
        aria-describedby={refusal ? refusalId : undefined}
        onChange={(event) => {
          setPrompt(event.target.value)
          onPrompt?.(event.target.value)
        }}
      />
      {panel}
      {refusal ? (
        <output className="composer-refusal" id={refusalId}>
          <span>{refusal.message}</span>
          {refusal.recovery}
        </output>
      ) : null}
      <div className="composer-bar">
        {chips}
        <span className="composer-go">
          <Pill type="submit" variant="primary" meta={meta} disabled={prompt.trim() === '' || busy}>
            {action}
          </Pill>
        </span>
      </div>
    </form>
  )
}
