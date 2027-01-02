import { z } from 'zod'
import { FILE_NAME } from '../audition/soundChoice'

/** What the games' routes take and answer (docs/specs/011-games/games.md). */

export const GAMES_FOLDER = '_games'
export const HOUSE_KEY_PREFIX = 'sgk_'

/** The largest tell: a game's items come in parts of so many. */
export const ITEMS_A_TELL = 50

const slug = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/i)
/** What a house calls one of its games. */
export const gameSlug = slug
const file = z.string().regex(FILE_NAME)
const instant = z.iso.datetime({ offset: true })
const words = (most: number) => z.string().trim().min(1).max(most)

/** A ring round a place of a picture: its middle and its half width, in hundredths of the picture. */
const ring = z.tuple([
  z.number().min(0).max(100),
  z.number().min(0).max(100),
  z.number().min(0.5).max(60),
])

const picture = z.strictObject({
  file,
  /** What is to be seen, for whoever cannot see it. */
  alt: words(200).optional(),
  /** Its width over its height, told where it has rings, so that they stand in their places however it is cut. */
  ratio: z.number().min(0.1).max(10).optional(),
  rings: z.array(ring).max(12).optional(),
})

/** Two pictures that differ at places, which a person can look for: the first as it was, the second as it became. */
const play = z.strictObject({
  files: z.tuple([file, file]),
  /** The width of each over its height. */
  ratio: z.number().min(0.1).max(10),
  rings: z.array(ring).min(1).max(12),
  /** Since when the two are as they are: what was said before was said of others. */
  at: instant,
})
export type Play = z.infer<typeof play>

/** One of the things that could stand at a place, chosen or not. */
const take = z.strictObject({
  id: slug,
  file,
  name: words(160),
  by: words(60).optional(),
  at: instant.optional(),
  /** Why it was chosen, or why it fell. */
  why: words(400).optional(),
  /** Why it cannot stand there now; it cannot be chosen then. */
  cannot: words(240).optional(),
})
export type Take = z.infer<typeof take>

/** A place of an item where one of several takes stands: the sofa of a photo, the look of a creature. */
const place = z.strictObject({
  id: slug,
  name: words(60),
  takes: z.array(take).min(1).max(12),
  /** The take that stands there; null while none was chosen. */
  stands: slug.nullable(),
})
export type Place = z.infer<typeof place>

const result = z.strictObject({
  stop: slug,
  pictures: z.array(picture).max(6).optional(),
  /** Which of the pictures was chosen, where they are takes of one thing. */
  chosen: z.number().int().min(0).max(5).optional(),
  /** What was found, where a stop leaves words behind and no picture. */
  words: words(200).optional(),
  /** A few words under it: "eighth round". */
  note: words(60).optional(),
  by: words(60).optional(),
  at: instant.optional(),
  /** What an agent does here at this moment. */
  now: z.strictObject({ says: words(80), since: instant }).optional(),
  places: z.array(place).max(12).optional(),
  /** What is asked of a person here: the question, and the two buttons that answer it. */
  asks: z.strictObject({ words: words(120), yes: words(24), no: words(24) }).optional(),
  /** What a person can play here, and then judge. */
  play: play.optional(),
  /** What the person said here before the studio heard it. */
  heard: z.strictObject({ words: words(400), at: instant }).optional(),
})
export type Result = z.infer<typeof result>

export const toldItem = z.strictObject({
  id: slug,
  name: words(120),
  by: words(60).optional(),
  /** When something last changed on it: the newest stand first. */
  at: instant,
  results: z.array(result).max(12),
})
export type ToldItem = z.infer<typeof toldItem>

/** What follows by itself from a word, as the game knows its own ways. */
const follows = z.strictObject({
  /** "The check, two fresh eyes and the page follow by themselves." */
  says: words(320),
  /** How long by the line's own past rounds; left out where nobody measured. */
  seconds: z.number().int().min(1).max(2_592_000).optional(),
})

/** The lines of a game's sounds and music, which the studio tells itself: no game names a line of its own so. */
export const HEARD_LINES = ['sound', 'music'] as const

/** How many there are at a part of a line's funnel, from what was looked at to what is in the game. */
const part = z.strictObject({
  id: slug,
  name: words(40),
  count: z.number().int().min(0).max(1_000_000_000),
  /** A few words under it: "22 set aside". */
  says: words(60).optional(),
  /** These can be played: the studio counts behind it what is ready for the reader, and what they judged. */
  plays: z.boolean().optional(),
})
export type Part = z.infer<typeof part>

/** One way of working, as a game tells it: with its other lines, or by itself. */
export const toldLine = z.strictObject({
  id: slug.refine((id) => !HEARD_LINES.some((one) => one === id), 'is the studio’s own'),
  /** Left out where a game has one line. */
  name: words(60).optional(),
  stops: z
    .array(
      z.strictObject({
        id: slug,
        name: words(40),
        /** Its two pictures stand side by side, each whole. */
        wide: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(10),
  funnel: z.array(part).max(12).optional(),
  choice: follows.optional(),
  wish: follows.optional(),
  /** What follows from a wish for all: how those that are made already are held against it. */
  wishForAll: follows.optional(),
})
export type Line = z.infer<typeof toldLine>

/** As many lines as a game tells together, and as many as it tells by themselves. */
export const LINES_MOST = 6

export const toldGame = z.strictObject({
  id: slug,
  name: words(90),
  lines: z.array(toldLine).max(LINES_MOST),
  /** How many agents are at it now. */
  agents: z.number().int().min(0).max(99),
  /** What its cue sheet calls the game, where Audition has one: who may see the game may then hear it as well. */
  sheet: words(64).optional(),
})
export type ToldGame = z.infer<typeof toldGame>

export const toldGames = z.strictObject({ games: z.array(toldGame).min(1).max(100) })

/** The most that a parcel holds beside its files, as JSON. */
const PARCEL_BYTES = 16 * 1024

/** What an item hands to its game: the studio keeps it, hands it on and never reads it. */
const parcel = z.strictObject({
  files: z.array(file).max(8),
  data: z
    .record(z.string(), z.json())
    .refine(
      (data) => new TextEncoder().encode(JSON.stringify(data)).byteLength <= PARCEL_BYTES,
      `holds at most ${PARCEL_BYTES} bytes`,
    ),
})
export type Parcel = z.infer<typeof parcel>

/** An item as its game sends it: one without a parcel is not ready for the game. */
const sentItem = toldItem.extend({ parcel: parcel.optional() })
export type SentItem = z.infer<typeof sentItem>

export const toldItems = z.strictObject({
  line: slug,
  items: z.array(sentItem).max(ITEMS_A_TELL),
  /** Items that are no more. */
  gone: z.array(slug).max(200).optional(),
})

export const filesAsked = z.strictObject({ files: z.array(file).max(2000) })
export const filesMissing = z.object({ missing: z.array(z.string()) })

/** What a person was given: to look, or to steer as well. */
export const GRANTS = ['looks', 'steers'] as const
export type Grant = (typeof GRANTS)[number]
export type Standing = Grant | 'owns'
export const standing = z.enum([...GRANTS, 'owns'])

/** How far a wish reaches: this one, or every one of its line, made already or still to come. */
export const REACHES = ['item', 'line'] as const
export type Reach = (typeof REACHES)[number]

export const RATINGS = ['good', 'so-so', 'bad'] as const
export type Rating = (typeof RATINGS)[number]
const rating = z.enum(RATINGS)

const share = z.number().min(0).max(100)
const count = z.number().int().min(0).max(999)

/** How it went for whoever played: what agents learn from beside the words. */
const played = z.strictObject({
  /** After how many seconds each place was found, in the order it was told; null for one that was not. */
  found: z.array(z.number().int().min(0).max(86_400).nullable()).max(12),
  hints: count,
  missed: count,
  /** Where it looked wrong: in the first picture or the second, and at which hundredths of it. */
  wrong: z.array(z.tuple([z.union([z.literal(0), z.literal(1)]), share, share])).max(12),
})
export type Played = z.infer<typeof played>

const verdict = z
  .strictObject({
    kind: z.literal('verdict'),
    stop: slug,
    /** The second picture that was played: a verdict on one that was changed meanwhile counts for nothing. */
    of: file,
    rating: rating.optional(),
    words: words(2000).optional(),
    played,
  })
  .refine(
    (said) => said.rating !== undefined || said.words !== undefined || said.played.wrong.length > 0,
    'says nothing: a rating, words, or a place that looked wrong',
  )

export const newWord = z.discriminatedUnion('kind', [
  verdict,
  z.strictObject({ kind: z.literal('choice'), stop: slug, place: slug, take: slug }),
  z.strictObject({ kind: z.literal('answer'), stop: slug, yes: z.boolean() }),
  z.strictObject({
    kind: z.literal('wish'),
    stop: slug.optional(),
    place: slug.optional(),
    words: words(2000),
    reach: z.enum(REACHES),
  }),
])
export type NewWord = z.infer<typeof newWord>

export const WORD_STATES = ['said', 'taken', 'plays', 'refused', 'withdrawn'] as const
export type WordState = (typeof WORD_STATES)[number]

export const WORD_KINDS = ['choice', 'wish', 'verdict', 'answer'] as const

const word = z.object({
  id: z.string(),
  kind: z.enum(WORD_KINDS),
  stop: z.string().nullable(),
  place: z.string().nullable(),
  take: z.string().nullable(),
  /** The wish as it was said, the name of the take that was chosen, the button that answered, or what was said beside a
   *  rating, if anything. */
  words: z.string(),
  /** Set for a verdict that rated. */
  rating: rating.nullable(),
  /** Set for an answer. */
  yes: z.boolean().nullable(),
  reach: z.enum(REACHES),
  /** Who said it, by name; `mine` for the one who reads it. */
  by: z.string(),
  mine: z.boolean(),
  byAgent: z.boolean(),
  at: z.string(),
  state: z.enum(WORD_STATES),
  /** Who has it, once somebody took it. */
  heldBy: z.string().nullable(),
  /** What the game said of it last. */
  says: z.string().nullable(),
  endedAt: z.string().nullable(),
})
export type Word = z.infer<typeof word>

const item = z.object({
  ...toldItem.shape,
  line: z.string(),
  said: z.array(word),
})
export type Item = z.infer<typeof item>

/** What of a line can be played, as it stands for the reader. */
const plays = z.object({
  ready: z.number(),
  judged: z.number(),
  /** How the judged were rated; one that has words alone is in none of them. */
  rated: z.record(rating, z.number()),
})
export type Plays = z.infer<typeof plays>

/** What of a line waits for a yes or a no, and what was answered. */
const asks = z.object({ waits: z.number(), yes: z.number(), no: z.number() })
export type Asks = z.infer<typeof asks>

/** Which of the items that ask something are looked through: those that wait, or those that were answered so. */
export const answered = z.enum(['not', 'yes', 'no'])
export type Answered = z.infer<typeof answered>

const shownLine = z.object({
  ...toldLine.shape,
  id: z.string(),
  items: z.array(item),
  /** Whether older ones lie behind these. */
  more: z.boolean(),
  /** Set where the funnel has a part that can be played. */
  plays: plays.nullable(),
  /** Set where an item asks something. */
  asks: asks.nullable(),
  /** Set for sounds and music: the game in Audition where they are heard and chosen. */
  audition: z.string().nullable(),
})
export type ShownLine = z.infer<typeof shownLine>

export const gameCard = z.object({
  /** A random id: a name never stands in an address or a log. */
  id: z.string(),
  name: z.string(),
  /** What its house calls it, which an app's tool names; null for a sheet by itself. */
  slug: z.string().nullable(),
  may: standing,
  agents: z.number(),
  /** When the game last told anything; null for one that never did. */
  heardAt: z.string().nullable(),
  lines: z.array(shownLine),
})
export type GameCard = z.infer<typeof gameCard>

export const board = z.object({
  games: z.array(gameCard),
  /** Every game that is open to the reader, by name; `makes` once it told a line of its own or has a cue sheet. */
  names: z.array(
    gameCard.pick({ id: true, name: true, slug: true }).extend({ makes: z.boolean() }),
  ),
})
export type Board = z.infer<typeof board>

export const saidWord = z.object({ word })

/** What is there to play or to answer after another; null when there is no other one. */
export const nextItem = z.object({ item: item.nullable() })

/** What people said and no agent has answered yet, house by house and oldest first. */
export const feedback = z.object({
  houses: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      words: z.array(
        z.object({
          ...word.shape,
          game: z.object({ id: z.string(), slug: z.string(), name: z.string() }),
          line: z.string(),
          item: z.string(),
          /** Null for an item that is no more. */
          itemName: z.string().nullable(),
          played: played.nullable(),
        }),
      ),
    }),
  ),
})
export type Feedback = z.infer<typeof feedback>

/** What the studio's owner last made of each item of a game, as an app with a tool of that game reads it. */
const ownerVerdicts = z.object({
  verdicts: z.array(z.object({ item: z.string(), rating, at: z.string() })),
})
export type OwnerVerdicts = z.infer<typeof ownerVerdicts>

/** What of a line is ready for its game, and what the owner made of it: all of it in one answer. */
const stock = z.object({
  /** Another one as soon as anything in `items` is. */
  revision: z.string(),
  items: z.array(
    z.object({
      item: z.string(),
      /** Another one as soon as the parcel is. */
      mark: z.string(),
      /** How the studio's owner last rated the item as it stands. */
      word: z.object({ rating, at: z.string() }).nullable(),
      /** What was answered to what the item asks, and whether the studio's owner did so in person. */
      answer: z.object({ yes: z.boolean(), at: z.string(), byOwner: z.boolean() }).nullable(),
    }),
  ),
})
export type Stock = z.infer<typeof stock>

export const parcelsAsked = z.strictObject({ items: z.array(slug).max(ITEMS_A_TELL) })
export const parcels = z.object({
  parcels: z.array(z.object({ item: z.string(), mark: z.string(), parcel })),
})
export type Parcels = z.infer<typeof parcels>

/** Where a house hears that the stock of a game became another; null takes the bell off. */
export const bellHung = z.strictObject({
  url: z
    .url({ protocol: /^https$/ })
    .max(500)
    .refine((url) => !/^https:\/\/[^/?#]*@/.test(url), 'holds a name or a password')
    .nullable(),
})

/** A word as the game's own keeper takes it. */
export const takenWord = z.object({
  id: z.string(),
  game: z.string(),
  line: z.string(),
  item: z.string(),
  kind: z.enum(WORD_KINDS),
  stop: z.string().nullable(),
  place: z.string().nullable(),
  take: z.string().nullable(),
  words: z.string(),
  rating: rating.nullable(),
  /** Set for a verdict. */
  played: played.nullable(),
  reach: z.enum(REACHES),
  by: z.string(),
  saidAt: z.string(),
  /** What holds the word and ends it, until its time runs out or somebody else takes it. */
  lease: z.string(),
  until: z.string(),
})
export type TakenWord = z.infer<typeof takenWord>

const holder = words(60)
/** A lease of a word: at least long enough to answer, at most a working day. */
const lease = z.number().int().min(30).max(28_800)

export const takeAsked = z.strictObject({
  by: holder,
  seconds: lease,
  games: z.array(slug).max(100),
})
export const wordHeld = z.strictObject({
  lease: z.uuid(),
  by: holder,
  seconds: lease,
  says: words(240).optional(),
})
export const wordEnded = z.strictObject({ lease: z.uuid(), plays: z.boolean(), says: words(400) })

export const house = z.object({
  id: z.string(),
  name: z.string(),
  heardAt: z.string().nullable(),
  games: z.array(z.object({ id: z.string(), name: z.string() })),
  people: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      /** The game that was given; null for all of them, those that come later too. */
      game: z.string().nullable(),
      may: z.enum(GRANTS),
    }),
  ),
})
export type House = z.infer<typeof house>
/** A cue sheet in Audition, and the house that the owner tied it to. */
const sheet = z.object({ id: z.string(), name: z.string(), house: z.string().nullable() })
export type Sheet = z.infer<typeof sheet>

export const houses = z.object({ items: z.array(house), sheets: z.array(sheet) })
export const newHouse = z.strictObject({ name: words(60) })
export const houseKey = z.object({ id: z.string(), key: z.string() })
export const grantAsked = z.strictObject({ may: z.enum(GRANTS), game: z.string().nullable() })
