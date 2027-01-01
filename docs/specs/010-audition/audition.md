# Audition

Audition is where a person chooses what a game sounds like: its sounds, its narrator's lines and its music. A game
publishes a sheet of its moments; a [casting](./castings.md) finds ten sounds for each, and the person chooses.

The examples are of "Harbour Lights", an invented game. This repository is public: nothing of a real game stands in
it, neither a sheet, a line, a prompt nor a picture.

## Words

- A **sheet** is what a game publishes: its moments, in its own groups and order.
- A **moment** is where in the game something is heard. It has a name in plain words, a group, `when`, a picture, and one
  or more of `sound`, `narration` and `music`. What is chosen lives in those three, each with its own fields.
- A **take** is one made sound, spoken line or song.
- A **pool** is the 1 to 8 sounds a game plays in turn at a moment, each with its own pitch, length and loudness. The
  sheet says how many the game would like; the person decides.
- **The ten** are the shortlist of a moment's newest casting. **The thirty** are sounds that were made without one.
- **More** is ten sounds made from one in hand, shown under the ten.
- A moment is **settled** when the person says so. A settled moment is **in the game** once the game has taken it back.
- A **scene** is a silent film of the game with the times and places at which its moments are heard.

## The sheet

- The schema is `apps/studio/src/shared/audition/cueSheet.ts`, one for a connected app and for a folder on a machine.
- It is strict: an unknown field is refused by its name. What one more game needs becomes a named field and a new
  version, never a free pair of key and value.
- A moment that is renamed says what it was called in `was`; so its choice stays.
- A game of hundreds of moments stands them under headings, and a heading may stand under one other.
- What plays today is a pool too: up to 8 files, each with the gain, pitch and length the game gives it. `level` says how
  loud a moment is in the game, so that a sound has its place where none plays yet.
- A sound says in `heard` what a player should hear. The words the studio thinks up begin there.
- A moment the game cannot play yet says in `waits` what it waits for. Nothing is made for it by itself.
- A scene's hit has `at` in seconds, `until` for a held sound, its moment, `where` as parts of the picture from 0 to 1, a
  spoken `line` when it is the narrator's, and the pitch and gain the game plays it with.
- A place with music says in `theme` what its songs are of, and in `setting` what goes on while they play. Both stand in the
  brief of its [castings](./castings.md).
- A line has an id of its own, never one made of its words: a reworded line keeps its recordings.
- A line's direction, as `[whispers]`, is for the voice alone: it is sent and counted with the words and never shown.
- A moment without a picture says so; the picture of another moment never stands in for it.

## The push

- The owner adds a game and gets its key, shown once. A new key ends the old one. Only its hash is kept.
- A key writes that one game's sheet and reads that game's settled choices, nothing else.
- The game makes the sheet out of its own code, by one command in its own repository, and sends it in three steps:
  - `POST /audition/push/look` answers every fault, what a push would change, in words, and which files are missing;
  - `PUT /audition/push/files/<hash>.<ext>` takes one missing file, and refuses one that is not what its name says;
  - `POST /audition/push` takes the sheet, whole or not at all. A fault or a missing file leaves the old one in place.
- A game that asks `look` and hears of no change is up to date. So its own check needs no file of its own.
- The studio remembers when a game last pulled. What was settled before that counts as taken by the game
  ([games.md](../011-games/games.md#sounds)).
- `GET /audition/pull` answers what is settled: per moment its pool, and per sound its file, tuning, words, prompt, model
  and licence. The game writes that into its repository as one change. It never loads from the studio while it is played.
- `GET /audition/pull/sounds/<moment>/<id>` hands out one settled sound as it was heard when it was chosen: a WAV file at
  its pitch, its length and its loudness, computed as the page does. Every sound stands at one loudness, which the pull
  names as `heardDb`, times its own gain. So a game raises all sounds of a moment by one number: as loud as the sound
  they replace. A file that says of itself what no recording has, ten samples a second for one, is no WAV here: `415`.
- `GET /audition/pull/lines/<moment>/<line>/<language>` hands out a settled line as it was said again: the recording as
  its voice made it. The pull names under `said` the languages a line has one in.
- The first push names the game. A sheet of another game is refused.

| The game                                  | The choice                                              |
| ----------------------------------------- | ------------------------------------------------------- |
| renames a moment                          | stays                                                   |
| splits one in two                         | both begin with a copy of the pool, both are open again |
| joins two                                 | both pools stand in the new one                         |
| drops a moment                            | is set aside with its takes, and comes back with the id |
| shortens a moment                         | stays, marked as longer than its moment                 |
| changes `when` or the picture             | stays, marked once as changed since                     |
| rewords a line that was reworded here too | both stand, the person chooses                          |
| adds a language                           | the tab says how many lines lack it                     |

## Who may open a game

- The owner may open every game. Anybody else needs access, per game and per person, given by the owner. Nobody has it
  by default, and a connected app never has.
- Who was given a game under [Games](../011-games/games.md) may open its sheet here as well, once the owner tied the sheet to
  that game's house: who looks there listens here,
  who steers there chooses here. Of two grants the wider one holds.
- A person `listens` or `chooses`. An agent may do what its person may, but only a person gives access or makes a key.
- No access, no such game and a wrong id give the same answer: `404`, in the same words.
- A game is addressed by a random id, in the API, in the browser's address and in every log. Its name stands in answers to
  those who may open it, and nowhere else.
- Pictures, takes and sheets are read through a signed-in route that checks every request. They are sent with
  `Cache-Control: private, no-cache` and an `ETag`, so that a withdrawal holds at once.
- That check reads no sheet: a page asks for a hundred files at once, and a sheet is some 100 KB.
- The public download never serves them, and an app's public manifest does not say that a sheet exists.

| Where a game could show                    | What a member without access sees                                |
| ------------------------------------------ | ---------------------------------------------------------------- |
| Jobs and the queue                         | "A private sound", without name or prompt; it counts in the wait |
| A machine's page                           | the count alone                                                  |
| A machine itself                           | the words of the job it makes, as any machine makes any job      |
| Library, Explore, Make, search, projects   | nothing: a take is no library asset until somebody files it      |
| The audit log                              | nothing, not even a gap                                          |
| Spend                                      | the sum, without the game                                        |
| Errors, page titles, addresses and notices | the `404`; a log names a game by a random key                    |

## The face

One moment stands on the screen: what happens on the left, what is said of a sound on the right, the sounds under both.

- The top holds the game, the tabs with how many are settled of how many (`Sounds 3 / 38`), and who may open it.
- Under it the game runs as a strip of small pictures, under its headings, in its own order. The first place of the strip
  is the round. A moment without a picture has its name.
- Each moment of the strip says by a shape and in words where it stands: it **waits for you**, it is **being cast**, it
  is **done**, or it has nothing to hear yet. Above the strip stand the place in the game and how many there are of each.
- The address names the game, the tab and the moment, so that a link opens what its sender saw.
- The bar at the foot holds at rest what is in the game, "Play all", "Keep" and "Skip". With a sound in hand come its pitch,
  length and loudness, back, on, and today's sound; "Undo" comes once there is something to undo. Each keeps its room, so
  that nothing jumps, and every key works whether or not its button is seen.
- No sound moves as one is pressed: the film is as high as what is said of any sound beside it.
- On a phone the picture stands above the ten, five in a row, the notes under them, and the bar holds the wish and what
  the thumb needs: play all, keep, next.

### Saving

Sounds, Music and Narration keep what a person chooses in the same way
([`choiceKeeper.ts`](../../../apps/studio/src/modules/audition/client/choiceKeeper.ts)).

- Each choice is saved as it is made. There is nothing to press.
- One that does not get through (no connection, a busy studio) goes again by itself: after a second, then after twice as
  long each time, 15 seconds at most. It goes at once when another choice gets through.
- As long as a choice does not stand in the studio, "Not saved yet, tried again by itself" stands beside the name of the
  game, whatever is done meanwhile. There it covers nothing, and nothing moves as it comes and goes.
- A choice that the studio refuses (the person may only listen, the game is gone) is not sent again: "Not saved", and why.
- What was sent without an answer may have landed. It goes again unchanged, before anything newer, and the studio counts
  a choice that comes twice on one revision once. So a lost answer never reads as somebody else's choice.
- A choice made on what somebody else changed since gives way to theirs, and the page says so.

### Sounds

**The ten**

- The film plays beside the ten, and starts anew with each sound, so that the two meet at the instant it is heard. A ring
  marks the place. A picture is cut to its row, and that place stays in sight.
- The film is shown close by, or in the round it was filmed in. There each sound meets the next place the moment has.
- The ten stand in one row, each a pad with its key, its shape and its name. A press plays it at once and takes it in
  hand. A pad not heard yet has a filled key, one in the pool is filled and has a tick.
- They stand mixed, never in the judge's order, and the same way each time the person comes back.
- `Space` plays them in turn and holds again. What is heard is in hand, so one key keeps it.
- After the tenth the page says how many were kept, and names a sound that was passed by though it fits the moment best.

**The notes**

- Beside the film stands what the judge says of the sound in hand: what it hears, which questions the sound meets best and
  which least, and what the judge would change.
- A mark says how well the sound fits the moment beside the others of its ten, by the judge's order: best, well, or least.
  It never says that a sound is good, nor that the judge is sure: on a person's own picks no judge agrees with him more
  often than a coin.
- A pad has its mark once its sound was heard here, so that the ear comes first.
- With nothing in hand the notes say when the moment comes.

**A casting on the page**

- A moment without a casting has its thirty, or nothing. The page offers to cast it, and says how many sounds that makes
  and how long it takes. It never casts by itself.
- One press above the strip casts every open moment that has no ten yet, with the count and the time on it. While more
  than one is cast, one press stops them all.
- Without a judge for sounds the page says so before a press: a casting then ends after its first pass, and shows ten that
  nobody judged. Casting all open moments is not offered, with the reason in its place.
- A casting that runs says what it does, how long still, and that it goes on without the page. The first ones that are
  good enough stand there at once. "Stop" keeps what was found.
- When it waits, the page says for what: a machine, its turn, or the words of the next day.
- When it is over the page says what came of it in plain words: fewer than ten were good enough, none was, nobody judged
  them, or it failed and why. What can be done about it is beside it, in one press.
- The ten of the castings before the newest stand under it, newest first, each with the wish it was cast for.
- The thirty stay to be heard behind "Thirty from before".
- What a casting left out can be read by pass and by idea, each take with its reason. A press plays one, another brings it
  back.
- A page that waits asks for one casting's progress at a time, at most once a second, the moment on the screen first. It
  asks nothing while it is hidden. Without a connection it says so and looks again by itself.

**Saying what is wanted**

- There is one place for it, always in sight, and `/` goes there. What the judge would change most often stands ready to
  press.
- As he types he says for what: all ten, this sound, or the whole game. The button says how long it takes.
- A wish for the whole game shows first how many open moments would be cast anew and how long that takes, and can hold for
  later castings alone.
- What was asked for stands above it until it is taken back.
- "Its words" shows what a sound was asked for with. They are changed by hand or by a wish; old and new stand side by side,
  and ten are made of the new ones.
- A sound is turned down in one press, with the reason: the wrong thing, ugly, tiring, too like another. It stays to be
  heard, says that it was turned down, and leaves the pool. Keeping it takes that back.

**The pool and more**

- The pool stands in the bar, 1 to 8, each with a way out. A ninth is refused in words.
- With a sound in hand there are three ways to more, each its own button with one slider from "a little" to "a lot":
  - **Bent a little**: the same sound at other pitches and lengths, there at once;
  - **Same words, another try**: the same words made again. Its slider has three places, which say what one gets: "Nearly
    the same" and "A near relative" begin from the sound in hand, "New tries of the same words" from the words alone;
  - **Other words**: new words for the same moment, from close to these to far from them.
- "Ten more" says before it is pressed how long it takes. They stand under the ten in a row of their own.
- A sound is refined from any sound: ten more of one, ten more of one of those, and so on. There is no most.
  - Each step goes on from the sound as it is in hand, with its pitch and its length. What a machine makes from a bent
    sound is bent the same.
  - The latest row stands first, right under the ten. Older rows move down.
  - Before its ten, a row shows the sound it was made from, which a press plays, and how it was asked for: the way, how
    far, and the pitch and length of that sound.
  - On a desk the ways to more are one key away however far down a person scrolls.
  - A name says the last step, never the whole way there: "Knot on wood, higher", "Knot on wood, try 12".
  - A row's sounds are fetched when it comes near the screen, and only a pad that changed is drawn anew.
- A judge hears the ten once they stand, each as it is bent. A sound that was heard here then says whether it fits the
  moment, and what it misses. Without a judge the row stays as it is.
- What a machine makes is cut to where it is heard and set to the loudness of the others. A silent, static, clipped, late
  or cut sound is made anew, twice at most.
- A row that is being made says what it waits for, goes on without the page, and stands there when the same browser opens
  the game again. It is no step to undo.
- "Clear" takes a row away. What the pool holds of it stays there.
- `Enter` settles the moment and goes to the next one that waits. With an empty pool it goes on and settles nothing. A
  change to a settled moment opens it again.

| Key                | What it does                                                            |
| ------------------ | ----------------------------------------------------------------------- |
| `1` to `0`         | plays one of the ten                                                    |
| `Q` to `P`         | plays one of the row under them                                         |
| `Space`            | plays all, or holds                                                     |
| `Z`, `X`           | back, on                                                                |
| `C`                | today's sound                                                           |
| `V`                | keeps the sound in hand, or takes it out                                |
| `A`, `S`, `D`, `F` | turns it down: the wrong thing, ugly, tiring, too like another          |
| `Enter`            | settles, and goes to the next moment                                    |
| `,` and `.`        | the moment before, the moment after                                     |
| `/`                | says what is wanted                                                     |
| `L`, `N`, `M`      | more like it, its words, where the ten came from; again or `Esc` closes |
| `B`                | opens the round, or closes it                                           |
| `Backspace`        | undoes                                                                  |

While the thirty stand alone, `1` to `0`, `Q` to `P` and `A` to `;` play them, by their place on the keyboard.

In the round `Space` plays or holds, `Z` and `X` play one place, `C` changes sides, and `Enter` steps into the moment.

- Every key has a button. A key does nothing while words are typed, nor with `Ctrl`, `Alt` or `Meta` held.

### Narration

- The moments that speak stand in the strip under their own headings. The film of the moment plays with each line.
- Each line is a row. A press or its number says it, and its words are written where they stand, in every language the
  game has. A moment may get lines the game does not have, and a line of the game may be left out for good.
- What is written is kept as soon as the person stops. The game's own words are one press away, and a line the game wrote
  anew meanwhile shows both.
- A language that was not written along is marked, so that no translation tells the old line.
- Beside a line stands how long it lasts, and by how much it passes the room its moment has. For a line written anew that
  is a guess, by the pace of the voice.
- "Say it again" has the voice say the words as they stand. The new recording stands above today's, each with its own
  words. A press on one hears it, "Take this" takes it with its words.
- Going back to words that were said before brings their recording back, and costs nothing.
- The bar has every line of the game said that waits for a voice, one after the other, and stops at the first refusal.
- `Enter` settles the moment, as in Sounds. The game takes back every settled moment whole: each line in every language,
  with what was written anew, added or left out.

`1` to `9` say a line, `Space` says them all or holds, `Z` and `X` go back and on, and `Backspace` undoes.

### Music

The page is that of Sounds: a place in the strip says where it stands, what happens is on the left, what is said of a song
on the right, the songs under both.

**The songs**

- A place says how long a player hears it on end, how many songs the game would like there, and what plays before it.
- Each song is a row: its name, what a musician would say of it, its length and its shape. A press or its number plays it.
  A press on the shape plays from that second. The next song follows at its end.
- What a musician would say of a song is never cut off. On a narrow page its maker stands on a line below, in every row.
- The songs of a casting stand in the judge's order, five and then three more behind one press. They are not mixed as the ten
  are: a song lasts minutes, so the one that fits the place best comes first. The mark of each row says how well it fits.
- The page says why the first stands first: the two questions it meets best, and the one it meets least.
- No row moves as a song is pressed. What is said of it stands beside the film, as high as that, and scrolls when it is
  longer, by keyboard as well; on a narrow page it stands under the rows.
- While a song is in hand no casting moves a row either: the page says that the judge has a new order, and one press shows it.
- Songs that were brought back and those of the castings before stand under the newest. The songs from before any casting
  stay behind one press, and stand in front where no casting found anything.

**Hearing a song**

- One song is heard at a time. Each keeps its place: a song that was left goes on from there, whatever was heard since, and
  the browser remembers it until the song was heard to its end.
- A song is heard under the game: a filmed round of that place plays over it again and again, with its sounds and its
  narrator. One press plays the song alone, in the same second. A place that no round was filmed of is heard alone.
- A song of minutes is judged in seconds:
  - **Loudest part**: it plays on from where it is loudest over ten seconds, which its shape marks. This is heard under the
    game too; the others are heard by themselves;
  - **All of it in 30 seconds**: six places from its first second to its last;
  - **Where the loop closes**: its last six seconds and its first six, as the game's own player joins them;
  - **Coming from** the place before: the song chosen there, or else its first, goes over into this one as the sheet says.
- While a song plays, a step to another song keeps the way it is heard: from loudest part to loudest part, or from thirty
  seconds to thirty seconds. After its thirty seconds the next song has its own, so all of them pass by without a press.
- A song made with ACE Music names it with a link wherever it is played, here and in the round, as its licence asks. The
  game does the same.

**A casting on the page, and saying what is wanted**

- Both are as in Sounds, with the same words, states and presses. A casting of songs takes about 21 minutes for 20 songs, and
  the page says so before the press. The songs that stood there stay to be heard meanwhile.
- A wish is for the songs of this place, for the song in hand, or for the music of the whole game.
- "Its words" can be changed by hand or by a wish, and new songs are cast from them. There are no other ways to more of a
  song.

**The choice**

- What the game plays stands in the bar, in the order it plays them, each with a way out. `Enter` settles the place, with
  the song in hand when nothing was kept.
- "Not this" stands beside "Keep" in each row, and in the bar for the song in hand. It turns a song down without a reason,
  whether or not it was heard; the same press takes that back. A reason can still be given beside the film.
- A song that is turned down leaves what the game plays. Keeping it takes that back.
- Once a song was turned down the bar says how many were, and offers new songs with the time they take; on a phone that
  stands under the rows. The new ones are cast from other words than those of the songs that were turned down.

| Key                | What it does                                                   |
| ------------------ | -------------------------------------------------------------- |
| `1` to `0`         | plays a song, by its row; `Q` to `P` the rows after the tenth  |
| `Space`            | plays, or holds                                                |
| `Z`, `X`           | back, on                                                       |
| `L`                | its loudest part                                               |
| `K`                | all of it in 30 seconds                                        |
| `C`                | under the game, or alone                                       |
| `V`                | keeps the song in hand, or takes it out                        |
| `G`                | does not pick it, without a reason, or takes that back         |
| `A`, `S`, `D`, `F` | turns it down: the wrong thing, ugly, tiring, too like another |
| `/`, `N`, `M`      | says what is wanted, its words, where the songs came from      |

`Enter`, `Backspace`, `B`, `,` and `.` do what they do in Sounds.

### The round

- A round of the game is a place of its own, to judge everything together: its film, large, with a ring where each moment
  happens, and every sound, line and song at the game's own levels.
- It plays what is in the pools, each pool in turn. A moment without a choice has today's sound, and says so. One press
  changes the whole round between today's sounds and the choice, at the same second.
- Beside the film the moments stand as rows of ticks along the time. The row that is heard is lit. A press on a row plays
  from there, and a press on its name takes that moment in hand.
- The narrator says a line as it was said again, and is silent where a line is never said.
- The sounds, the narrator and the music can each be shut by itself.
- "One back" and "One on" play a single place of the round and hold after it.
- From any second a person steps into the moment that bothers them. Coming back, the round stands at that second.

## Loudness

- Thirty sounds stand at one loudness, and today's sound beside them at the same one, so that louder never wins.
- In a scene everything plays at the game's own levels: a chosen sound is as loud there as the one it replaces.
- Music plays 10 dB under the narrator, however loud a song was made, and at 0.3 of that while he speaks. The song alone
  plays at the same level.

## Money

- Sounds and songs are made on the team's own machines and cost nothing.
- Other words come from Claude, one task a press, as all words do ([brainstorming](../008-brainstorm/brainstorming.md#words)).
- A spoken line is made by a hosted voice and counted in characters. The number stands on the button before it is
  pressed, with how long the line will last and whether it fits its moment.
- The studio has a ceiling of characters in all, in its code, which only its owner's word raises. What is left stands in
  the bar. One statement checks and reserves before the call, and the provider's own count settles it.
- A refused line gives its characters back. A line whose answer never came keeps them, as it may have been said.
- One press is paid for once, however often it arrives. Only a new press on "Say it again" pays for the same words anew.
- A person pays, signed in to the studio, never an agent. Without a key, development hums the line instead.
- Whether the key may ask for a voice is learned by asking for a voice nobody has, which costs nothing.
