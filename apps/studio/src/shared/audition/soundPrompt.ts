/** The words a sound is made from: `bare`, as a person reads them, and `tagged`, as the sound model is asked. */

/** What the sound model is told besides the words: the tag its library gives a sound effect. */
const TAG = 'TrackType: SFX'

const bare = (prompt: string): string => prompt.replace(TAG, '').trim()

const tagged = (prompt: string): string => `${bare(prompt).replace(/[.\s]*$/u, '.')} ${TAG}`

export const SoundPrompt = { bare, tagged } as const
