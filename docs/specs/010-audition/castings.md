# Castings

A **casting** is the back and forth that finds the sounds of one moment, or the songs of one place, before a person
listens. Takes are made, a [judge](../009-generation/audio-judges.md) hears them, what it says changes the words, and the
next takes are made. The person hears the few that are good, fit and differ. His ear decides; the judge only spares it.

The examples are of "Harbour Lights", an invented game, as everywhere in [Audition](./audition.md).

## Words

- A **pass** is one turn: ideas are written, takes are made, gated and heard.
- An **idea** is a name and the words a take is made from. Several takes are made of one idea.
- The **gate** is plain measuring: a silent, static, clipped, late or cut take goes out before anybody hears it. It stands
  in the studio for sounds (`shared/audition/take.ts`), which trims and levels what it keeps. For songs it stands behind
  their hearing (`shared/casting/songGate.ts`), as only the worker reads an MP3.
- The **shortlist** is what a casting shows: ten sounds, or five songs with the next three behind one press.
- A take that was heard and is not on the shortlist is **left out**, with the reason in a few words.
- A **wish** is what a person asked in his own words: "drier, less metal". It holds for one moment or for the whole game,
  until he takes it back.

## The brief

- It is made from the sheet: what the game is, how it should sound, the moment, when it comes, what should be heard, how
  often, how long, what plays with it, and the hint. For music also the place's `theme` and `setting`, how long a player
  hears it on end, and which place's music it follows.
- The wishes stand after it, the newest last, the game's before the moment's. A wish wins over the sheet.
- What is in the pool is named as what he has kept, by names that say nothing of a sound; what he refused with a reason as
  "he does not like". Of songs, what is in is named as what plays there already: the next ones belong with them and repeat
  none of them.
- The brief of a casting is kept as it was, so that a shortlist can say what it was made for.

## Sounds: from a brief to ten

| Step          | What                                                                                             | Number      |
| ------------- | ------------------------------------------------------------------------------------------------ | ----------- |
| 1. Questions  | The writer turns the brief into yes or no questions, fixed for the whole casting                 | 8 yes, 2 no |
| 2. Ideas      | Each differs in one named way: what sounds, what happens to it, its matter, its room, its manner | 8           |
| 3. Takes      | Several tries of each idea                                                                       | 6 each: 48  |
| 4. Gate       | Trimmed, set to one loudness, measured                                                           |             |
| 5. Hearing    | Every take that is left, with notes on the best                                                  | 1 job       |
| 6. Pass two   | Four ideas go on: the two best, and the two best by their weakest questions, rewritten           | 4 x 6: 24   |
| 7. Pass three | Only when fewer than ten good ones that differ stand on the shortlist                            | at most 16  |
| 8. Shortlist  | Chosen as a set that differs                                                                     | 10          |

- **Good enough** is a score above the line that the benchmark set for the judge, and the score is more than the fit: it
  holds how much a take sounds like what was asked as well. The page never fills up with what is not:
  "7 were good enough" is an honest shortlist, and says what to ask for next.
- An idea is written anew by itself, in a question of its own: of two in one answer, the writer mends the first by what the
  second missed. It gets back the brief, the words of the idea, which questions to keep, and a number for each thing to
  change. It answers which words of the prompt go and which come in their place, and nothing else of the prompt changes.
- Claude writes the words, through Runa ([brainstorming](../008-brainstorm/brainstorming.md#words)). A pass orders all it wants
  at once: the questions and the ideas, and later every idea that goes on, four for sounds and two for songs. So a pass
  is one round trip. What does not read is asked for again alone, three times in all; an idea that never reads is left out.
- A sound that the brief names in two parts ("a soft knock of wood, then the rope lands") has both in its words: where the
  writer leaves out the second, it is put behind the first.
- The writer first says in one line what is wanted, and makes its questions from that line, which is the caption as well.
  Each idea has its own way to differ, named in what it is asked. Of the ideas, and of the
  questions that want yes, three quarters that read are enough.
- It answers in plain lines, never in JSON: a line that went wrong costs only itself.
- A pass that lifts neither the best take nor the length of the shortlist is the last. An idea is written anew once.
- The takes of a pass are made in turn, one of each idea first. A rewritten idea begins from the same noise as the one it
  was, so that only its words changed.
- All that was heard is weighed together after each hearing, so that a take of the third pass stands beside one of the
  first.

## Music: from a brief to five

| Step          | What                                                                                      | Number   |
| ------------- | ----------------------------------------------------------------------------------------- | -------- |
| 1. Questions  | Six that want yes and one that wants no by the writer, and three that every song is asked | 10       |
| 2. Ideas      | Each of another kind: another style, other instruments, another pace; one without a beat  | 4        |
| 3. Songs      | MP3, kept as they come                                                                    | 3 each   |
| 4. Hearing    | Every song from its beginning to its end, up to 290 seconds, in one go                    | 1 job    |
| 5. Gate       | By what the worker measured as it heard them                                              |          |
| 6. Pass two   | Two ideas go on: the best, and the best by its weakest questions, rewritten               | 2 x 2: 4 |
| 7. Pass three | The same again, whatever pass two brought                                                 | 2 x 2: 4 |
| 8. Shortlist  | In order: five in front and three behind one press                                        | 8        |

- Game music is an atmosphere, never a tune that asks for attention. Every casting asks for that by itself, whatever the
  sheet says: fixed words stand behind the prompt of each song (`shared/audition/songPrompt.ts`), and three of its
  questions ask whether it stays in the background, has a melody that wants attention, or a voice.
- A loop is asked for as long as a player hears it, at least one minute and at most three, and to stay the same from the
  first bar to the last. A song that plays once is asked for as long as it may be heard, at most 280 seconds.
- **The gate**: silent (under -45 LUFS), clipped, a quarter shorter or longer than was asked, longer than a judge hears.
  A song that plays once breaks off when its end lies less than 30 dB under its loudest. A loop jumps when its end and its
  beginning differ by more than 30 dB. Of 24 songs of the song model that ended by themselves or not, whole ones ended 33
  dB and more under their loudest, and broken ones 23 at most.
- Its level, its shape, its tempo and its key are the worker's measures ([The job](../009-generation/audio-judges.md#the-job)), never the judge's. A
  song from a machine that does not measure is let through, drawn flat, at the level the song model gives every song.
- Each song of the shortlist lies where the page of the game reads songs, with its words, its seed and its model, which
  names ACE Music there, in the round and in what a game takes back. One that was chosen never leaves with the shortlist.
- The first says why it stands first: the two questions it meets best, and the one it meets worst.
- A place that wants more songs than a shortlist holds is cast again.

**A casting that begins with the songs that lie there** (`"filed": true`, `--filed`)

- Its first pass makes nothing: the judge hears the songs of the place, whoever made them, but for those a person turned
  down there. One hearing holds 24; with more it is refused, and says so.
- Its questions come from the brief, as always. The best of them, and the best by its weakest questions, go on to pass two
  and three, so new songs are made where the old ones fall short: eight in all.
- Its shortlist holds 20, old and new in one order, five in front. What it leaves out says why, and stays where it lay: a
  casting never takes away a song that it did not make, nor changes its words.
- Nobody asked for the length or the loop of a song that lay there, so its gate turns away only what is silent, clipped
  or longer than a judge hears.

## Going on by itself

- A casting is a row in the database and a step that can be taken again without harm. It is stepped when one of its jobs
  ends, when somebody looks at it, and by the clock every five minutes. It never needs an open page.
- A step has the casting to itself and writes in one batch, which counts only while nobody stopped it. A job is written
  down before it is queued, and its name is made from its casting: a step that is taken again finds it, and queues only
  what is missing. A step that died lets go after two minutes; ten in a row end the casting as `failed`.
- A sheet that is pushed changes nothing of a casting that runs. It follows its moment to a new name, into the first half
  of a split; of two that a joined moment brings together the newer goes on. Without its moment it is `stopped`.
- `writing`, `making`, `hearing`, then `done`; or `stopped` by a person; or `failed` with the reason.
- The takes it has are shown at once: the first shortlist stands after the first hearing and may still change until the
  casting is done. A take that a person put in the pool stays.
- At most 6 jobs of one casting, and 12 of all castings together, are in the queue at once; of songs 2 and 4. The queue
  knows no first and last, so that is why a person's own press waits seconds. The oldest casting takes the free places
  first; sounds and songs stand in lines of their own.
- It says what it does and for how long still: "Second pass: listening to 24", "about 4 minutes".
- When no machine is free, or none can judge, it says so and goes on once one can. Without a judge in the studio it ends
  after its first pass and shows what the gate let through.
- What failed three times is given up by the casting itself, whatever the queue still means to try: it cancels the job. A
  sound is then lost with its reason. After a hearing the takes that passed the gate are shown in the order they were
  made, and the page says that nobody has judged them.
- A casting that waits for its words holds nothing: it is stepped when they are brought. After three minutes it says that it
  waits for Claude, who writes once Runa's computer is on.
- A look reads one row of the casting, and a step a few. Its takes have a table of their own (`auditionCastingTake`);
  those on the shortlist are copied to where the page of the game reads takes, and taken away again when they leave it
  and nobody chose them.
- A job that is done leaves the queue's table, and its raw file the storage, once the casting has taken it over: the
  Library and the queue read no more for all the castings there were. What failed stays, with its reason.
- One casting of sounds and one of songs run at a moment at a time. A new one replaces a running one after a question.

## Steering

- **A wish** for the moment: ten new ones are cast from it. For the sound in hand: they begin at its idea.
- **A wish for the whole game** holds for every moment that is still open. The person chooses whether they are cast anew
  now, and sees how many and how long.
- A wish is of the sounds or of the songs: "less metal" for every sound says nothing of the music. So is a refusal.
- Up to four wishes stand ready to press: what the judge would change most often, in its own words and never from thin
  air. The writer is not asked for them.
- **The words** a take was made from can be read, written anew by hand, or changed by a wish; old and new stand side by
  side before anything is made.
- The three ways to more of one sound stay as they are ([Audition](./audition.md), Sounds). Their ten are heard as well.
  - `POST …/sounds/:moment/hearings` takes the row, `{ "sounds": [{ "id", "take", "semitones", "stretch" }] }`, 10 at most, once
    it stands. It answers the hearing's `id`, or `null` when the studio has no judge for sounds: the row then stays as it is.
  - `GET …/sounds/:moment/hearings/:id` answers `hearing`, `done` or `failed`, and of each sound whether it `fits` the moment,
    the question it `misses` most when it does not, and the judge's words. The best stands first.
  - They are asked what the newest casting of the moment asked; without one the writer asks anew. A bent sound is heard as it
    is bent.
  - No sound of the ten is taken away or moved: the person asked for them.
- A refusal may say why in one press: the wrong thing, ugly, tiring, too like another. It leaves the shortlist of a casting
  that runs at the next hearing, and stands in every later brief of its moment until it is taken back.
- With the refusal the words are kept that it was made from. Whoever writes the ideas of a later casting there reads those of
  the newest six, and is told to write none that is like them: a name alone does not say what to leave.
- A wish and a refusal follow their moment when a sheet renames it; a wish goes into every part of a split.
- A take that was left out can be brought back: it then stands where the page of the game finds it, and can be chosen.

## What it learns

- A person's own picks do not change the order: on the benchmark a preference learned from them did not help for sounds.
- The studio counts how often he picked what the judge put high, and shows it beside the benchmark.

## The API and the command

- `POST /audition/games/:game/castings` starts one or many, `{ "subject"?, "moments", "from"?, "filed"?, "anew"? }`: `from`
  is the idea they begin at, `filed` begins with the songs that lie there, and `anew` ends one that runs there. `GET` lists the newest of every moment, or with `?moment=` all of
  one; `POST …/castings/:id/stop` ends one.
- `subject` is `sound` or `music`, in the body of a casting and of a wish, and as `?subject=` of the list; `sound` where it is
  left out.
- `GET …/castings/:id/progress` is for a page that looks each second: what it does, how long still, and the shortlist.
- `GET …/castings/:id` tells the passes, every take that was heard, with its answers, its notes and why it was left out.
  A song has its level, its tempo and key, and its shape as well.
- `inFront` says how many of a shortlist stand in front; the others stand behind one press.
- `GET` and `POST …/wishes`, `DELETE …/wishes/:id`; a wish without a moment holds for the whole game.
- `GET …/refusals`; `PUT` and `DELETE …/refusals/:moment/:file`, with `{ "why": "wrong" | "ugly" | "tiring" | "alike" }`.
- `POST …/sounds/:moment/words` and `POST …/songs/:moment/words` answer a prompt changed by a wish, and make nothing.
- `POST …/castings/:id/takes/:take/rescue` brings back a take that was left out.
- An agent does all of it with `yarn studio audition games|cast|castings|show|stop|wish|refuse|rescue|words …`, by its
  person's access. A game is named by its name or how its id begins, a casting by its moment or how its id begins, and a
  sound or a song by its name or how its file begins.
- `cast` and `castings` with `--wait` end when all are done, and say on the way what changed. After the time they were
  given they end as well, with an error that names what is still open.
- How a game goes from its sheet to the files in it stands in
  [Casting sounds and songs](../../instructions/casting-sounds-and-songs.md).
- `yarn studio judge --for sound|music --brief <file> <audio>…` has any files heard, for work outside Audition.
- Access, privacy and the queue's silence about a private game are Audition's.
