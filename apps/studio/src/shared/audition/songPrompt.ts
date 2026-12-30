/**
 * The words a song is made from: `bare`, as a person reads and changes them, and `tagged`, as the song model is asked.
 * The music of a game is an atmosphere, never a tune that wants attention, so every song is asked for as one.
 */

const BEHIND =
  'Instrumental, without vocals. A quiet and even atmosphere that stays in the background, without a lead melody, solos, build-ups or drops.'
/** Its end is to run into its beginning. */
const STEADY =
  'The arrangement stays the same from the first bar to the last, without an intro, an outro or a fade.'

const bare = (prompt: string): string => prompt.replace(BEHIND, '').replace(STEADY, '').trim()

const tagged = (prompt: string, { loop }: { readonly loop: boolean }): string =>
  [bare(prompt).replace(/[.\s]*$/u, '.'), BEHIND, ...(loop ? [STEADY] : [])].join(' ')

export const SongPrompt = { bare, tagged } as const
