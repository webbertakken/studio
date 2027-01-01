// The reasoning of a recommendation, which its agent writes as light Markdown: paragraphs, lists and bold words.
import type { ReactNode } from 'react'

const BOLD = /\*\*([^*]+)\*\*/
const ITEM = /^(\s*)[-*] (.*)$/

const bolded = (line: string): ReactNode[] =>
  line
    .split(BOLD)
    .map((part, at) => (at % 2 === 1 ? <strong key={`${at} ${part}`}>{part}</strong> : part))

type Block = {
  readonly kind: 'words' | 'list'
  readonly lines: readonly { text: string; depth: number }[]
}

/** Lines that follow each other are one paragraph or one list. */
const blocksOf = (source: string): readonly Block[] =>
  source.split('\n').reduce<readonly Block[]>((blocks, line) => {
    const item = ITEM.exec(line)
    const text = (item?.[2] ?? line).trim()
    const kind = item === null ? 'words' : 'list'
    if (text === '') return [...blocks, { kind: 'words', lines: [] }]
    const entry = { text, depth: (item?.[1]?.length ?? 0) >= 2 ? 1 : 0 }
    const last = blocks.at(-1)
    return last?.kind === kind && last.lines.length > 0
      ? [...blocks.slice(0, -1), { kind, lines: [...last.lines, entry] }]
      : [...blocks, { kind, lines: [entry] }]
  }, [])

export const RichText = ({ children }: { readonly children: string }) => (
  <div className="pb-rich">
    {blocksOf(children)
      .filter(({ lines }) => lines.length > 0)
      .map(({ kind, lines }) =>
        kind === 'list' ? (
          <ul key={lines[0]?.text}>
            {lines.map(({ text, depth }) => (
              <li key={text} data-depth={depth}>
                {bolded(text)}
              </li>
            ))}
          </ul>
        ) : (
          <p key={lines[0]?.text}>{bolded(lines.map(({ text }) => text).join(' '))}</p>
        ),
      )}
  </div>
)
