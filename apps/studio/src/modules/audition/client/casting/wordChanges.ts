/** What changed between two prompts, word by word, so that old and new are read side by side. */

export type Piece = { readonly text: string; readonly kind: 'same' | 'gone' | 'new' }

const wordsOf = (text: string): readonly string[] => text.match(/\S+\s*/gu) ?? []

/** For each pair of places the length of the longest run of words both still have from there on. */
const sharedFrom = (before: readonly string[], after: readonly string[]): readonly number[][] => {
  const shared = Array.from({ length: before.length + 1 }, () =>
    Array.from({ length: after.length + 1 }, () => 0),
  )
  const at = (row: number, column: number) => shared[row]?.[column] ?? 0
  for (let row = before.length - 1; row >= 0; row -= 1)
    for (let column = after.length - 1; column >= 0; column -= 1) {
      const line = shared[row]
      if (line === undefined) continue
      line[column] =
        before[row]?.trim() === after[column]?.trim()
          ? 1 + at(row + 1, column + 1)
          : Math.max(at(row + 1, column), at(row, column + 1))
    }
  return shared
}

const between = (old: string, next: string): readonly Piece[] => {
  const [before, after] = [wordsOf(old), wordsOf(next)]
  const shared = sharedFrom(before, after)
  const pieces: Piece[] = []
  const add = (text: string, kind: Piece['kind']) => {
    const last = pieces.at(-1)
    if (last?.kind === kind) pieces[pieces.length - 1] = { text: last.text + text, kind }
    else pieces.push({ text, kind })
  }
  let [row, column] = [0, 0]
  while (row < before.length || column < after.length) {
    const [gone, come] = [before[row], after[column]]
    if (gone !== undefined && come !== undefined && gone.trim() === come.trim()) {
      add(come, 'same')
      row += 1
      column += 1
    } else if (
      gone !== undefined &&
      (come === undefined || (shared[row + 1]?.[column] ?? 0) >= (shared[row]?.[column + 1] ?? 0))
    ) {
      add(gone, 'gone')
      row += 1
    } else if (come !== undefined) {
      add(come, 'new')
      column += 1
    }
  }
  return pieces
}

export const WordChanges = { between } as const
