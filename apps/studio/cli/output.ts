/**
 * Compact, line-per-thing output (docs/specs/015-studio/agent-access.md#the-studio-cli): ids as their
 * first eight characters, times in UTC, columns padded so a list reads as a table.
 */

/** Characters of an id the CLI prints. */
const CLI_ID_PREFIX_LENGTH = 8

export const shortId = (id: string): string => id.slice(0, CLI_ID_PREFIX_LENGTH)

/** `2026-10-04 14:02` (UTC), or `-` for none. */
export const when = (iso: string | null | undefined): string =>
  iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : '-'

/** Rows of cells as aligned lines; the last column is never padded. */
export const table = (rows: ReadonlyArray<ReadonlyArray<string>>): string[] => {
  const widths: number[] = []
  for (const row of rows) {
    for (const [index, cell] of row.entries()) {
      widths[index] = Math.max(widths[index] ?? 0, cell.length)
    }
  }
  return rows.map((row) =>
    row
      .map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index] ?? 0)))
      .join('  ')
      .trimEnd(),
  )
}

/** A token estimate for text an agent reads: characters over three (structured text). */
export const tokensOf = (text: string): number => Math.ceil(text.length / 3)
