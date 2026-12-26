import type { Song } from '../../../../shared/audition/auditionApi'
import type { Moment } from '../../../../shared/audition/cueSheet'
import type { Before } from './musicDesk'

/** What the page says of a game's music (docs/specs/010-audition/audition.md, Music). */

/** Seconds as a player reads them: "2:39". */
const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

const songs = (count: number): string => (count === 1 ? 'one song' : `${count} songs`)

const MINUTES_FROM = 100
const onEnd = (seconds: number): string =>
  seconds >= MINUTES_FROM
    ? `about ${Math.round(seconds / 60)} minutes on end`
    : `about ${Math.round(seconds)} s on end`

/** How long a player hears it, and how many songs the game takes turns with. */
const metaOf = ({ music }: Moment): string =>
  music === undefined
    ? ''
    : `${onEnd(music.lasts.usual)} · the game would like ${songs(music.songs)} here`

const GOES = { cut: 'cuts to it', fade: 'fades out', crossfade: 'goes over into it' } as const

/** How the place before goes over into this one: "goes over into it in 2 s". */
const changeOf = ({ change }: Before): string =>
  change.change === 'cut' ? GOES.cut : `${GOES[change.change]} in ${change.seconds} s`

const inASentence = (name: string): string => name.charAt(0).toLowerCase() + name.slice(1)

const TURNS = new Intl.PluralRules('en', { type: 'ordinal' })
const ENDINGS: Readonly<Record<string, string>> = { one: 'st', two: 'nd', few: 'rd' }
/** Which place a song has in the order the game plays them. */
const turnOf = (index: number): string => `${index}${ENDINGS[TURNS.select(index)] ?? 'th'}`

/** A song in one line: what a musician would say of it, and how long it is. */
const aboutOf = ({ about, seconds }: Song): string =>
  [about, clock(seconds)].filter((part) => part !== null).join(' · ')

export const MusicWords = { clock, metaOf, changeOf, inASentence, turnOf, aboutOf } as const
