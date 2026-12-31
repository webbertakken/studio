/**
 * The keyboard is the thirty: its three upper rows are the three rows of ten (audition.md, Sounds). Keys are read by
 * where they lie, never by their letter, so that every keyboard layout plays alike.
 */

const ROWS: readonly (readonly string[])[] = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((digit) => `Digit${digit}`),
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'].map((letter) => `Key${letter}`),
  [...['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'].map((letter) => `Key${letter}`), 'Semicolon'],
]

/** Where the third row stands empty, beside a casting, its keys turn a sound down or ask for more like it. */
export const HAND_PLACES = { row: 10, refuse: [20, 21, 22, 23], more: 28 } as const

const CODES = ROWS.flat()
const LABELS: Readonly<Record<string, string>> = { Semicolon: ';' }

/** Among songs, which have no third row, its keys turn the one in hand down without a reason, or hear it in a short way. */
export const SONG_PLACES = { not: 24, short: 27, loudest: 28 } as const

/** What a key asks for besides a sound. */
export type Command =
  | 'all'
  | 'back'
  | 'on'
  | 'today'
  | 'pool'
  | 'settle'
  | 'undo'
  | 'round'
  | 'before'
  | 'after'
  | 'wish'
  | 'words'
  | 'left'

const COMMANDS: Readonly<Record<string, Command>> = {
  Space: 'all',
  KeyZ: 'back',
  KeyX: 'on',
  KeyC: 'today',
  KeyV: 'pool',
  Enter: 'settle',
  Backspace: 'undo',
  KeyB: 'round',
  Comma: 'before',
  Period: 'after',
  Slash: 'wish',
  KeyN: 'words',
  KeyM: 'left',
}

type Press = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'metaKey'>

export const Keys = {
  /** What stands on the key of a place: the letter of an American keyboard, or null past the thirty. */
  labelOf: (place: number): string | null => {
    const code = CODES[place]
    return code === undefined ? null : (LABELS[code] ?? code.replace(/^(Digit|Key)/, ''))
  },

  /** The place or the command a press asks for; null when it means something else to the browser. */
  read: ({ code, ctrlKey, altKey, metaKey }: Press): number | Command | null => {
    if (ctrlKey || altKey || metaKey) return null
    const place = CODES.indexOf(code)
    return place === -1 ? (COMMANDS[code] ?? null) : place
  },
} as const
