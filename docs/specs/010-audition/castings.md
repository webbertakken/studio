# Castings

A **casting** is the back and forth that finds the sounds of one moment, or the songs of one place, before a person
listens. Takes are made, a [judge](../009-generation/audio-judges.md) hears them, what it says changes the words, and the
next takes are made. The person hears the few that are good, fit and differ. His ear decides; the judge only spares it.

The examples are of "Harbour Lights", an invented game, as everywhere in [Audition](./audition.md).

## Words

- A **pass** is one turn: ideas are written, takes are made, gated and heard.
- An **idea** is a name and the words a take is made from. Several takes are made of one idea.
- The **gate** is plain measuring: a silent, static, clipped, late or cut take goes out before anybody hears it. It stands
  in the studio for sounds (`shared/audition/take.ts`), which trims and levels what it keeps.
- The **shortlist** is what a casting shows: ten sounds, or five songs with the next three behind one press.
- A take that was heard and is not on the shortlist is **left out**, with the reason in a few words.
- A **wish** is what a person asked in his own words: "drier, less metal". It holds for one moment or for the whole game,
  until he takes it back.

## The brief

- It is made from the sheet: what the game is, how it should sound, the moment, when it comes, what should be heard, how
  often, how long, what plays with it, and the hint. For music also the place's theme and setting.
- The wishes stand after it, the newest last, the game's before the moment's. A wish wins over the sheet.
- What is in the pool is named as "he likes", what he refused with a reason as "he does not like".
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

- **Good enough** is a fit above the line that the benchmark set for the judge. The page never fills up with what is not:
  "7 were good enough" is an honest shortlist, and says what to ask for next.
- The writer gets back the brief, the whole words of the idea, which questions to keep and which to repair, and the
  notes. It answers one new whole prompt, no longer than the last.
- A pass that lifts neither the best take nor the length of the shortlist is the last. An idea is written anew once.
- The takes of a pass are made in turn, one of each idea first. A rewritten idea begins from the same noise as the one it
  was, so that only its words changed.
- All that was heard is weighed together after each hearing, so that a take of the third pass stands beside one of the
  first.

## Music: from a brief to five

- Four ideas with three songs each, then two ideas rewritten twice with two songs each: twenty songs.
- A song is judged on the whole, and on its beginning, its middle and its end; for what must not be heard the worst counts.
- Tempo, key, loudness over time and the seam of its loop are measured by the worker with the hearing, and never taken
  from the judge.
- Game music is an atmosphere, never a tune that asks for attention: every music casting asks for that by itself.
- The shortlist stands in order. The first says why it stands first: the two things it meets best, and the worst.
- A place that wants more songs than a shortlist holds is cast again; what is in is named, so that the next ones belong
  with them and do not repeat them.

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
  first.
- It says what it does and for how long still: "Second pass: listening to 24", "about 4 minutes".
- When no machine is free, or none can judge, it says so and goes on once one can. Without a judge in the studio, or with
  one that says yes to every question of silence, it ends after its first pass and shows what the gate let through.
- What failed three times is given up by the casting itself, whatever the queue still means to try: it cancels the job. A
  sound is then lost with its reason. After a hearing the takes that passed the gate are shown in the order they were
  made, and the page says that nobody has judged them.
- The words model has a budget of the day. A casting that finds it spent waits for the next day and says so. It asks one
  question a pass and one more at the start; what does not read is asked again, three times in all.
- A look reads one row of the casting, and a step a few. Its takes have a table of their own (`auditionCastingTake`);
  those on the shortlist are copied to where the page of the game reads takes, and taken away again when they leave it
  and nobody chose them.
- A job that is done leaves the queue's table, and its raw file the storage, once the casting has taken it over: the
  Library and the queue read no more for all the castings there were. What failed stays, with its reason.
- One casting a moment runs at a time. A new one replaces a running one after a question.

## Steering

- **A wish** for the moment: ten new ones are cast from it. For the sound in hand: they begin at its idea.
- **A wish for the whole game** holds for every moment that is still open. The person chooses whether they are cast anew
  now, and sees how many and how long.
- Up to four wishes stand ready to press: what the judge would change most often, in its own words and never from thin
  air. The words model is not asked for them.
- **The words** a take was made from can be read, written anew by hand, or changed by a wish; old and new stand side by
  side before anything is made.
- The three ways to more of one sound stay as they are ([Audition](./audition.md), Sounds). Their ten are heard as well.
- A refusal may say why in one press: the wrong thing, ugly, tiring, too like another. It leaves the shortlist of a casting
  that runs at the next hearing, and stands in every later brief of its moment until it is taken back.
- A wish and a refusal follow their moment when a sheet renames it; a wish goes into every part of a split.
- A take that was left out can be brought back: it then stands where the page of the game finds it, and can be chosen.

## What it learns

- Every pick, refusal and rescue is kept as a comparison between takes that were shown together.
- From 15 comparisons over three moments on, a small preference on the takes' prints adds to the order. It weighs at most
  half as much as fit until 60, and nothing before 15. The page says when it takes part.
- The studio counts how often he picked what the judge put high, and shows it beside the benchmark.

## The API and the command

- `POST /audition/games/:game/castings` starts one or many, `{ "moments", "from"?, "anew"? }`: `from` is the idea they begin
  at, and `anew` ends one that runs there. `GET` lists the newest of every moment, or with `?moment=` all of one;
  `POST …/castings/:id/stop` ends one.
- `GET …/castings/:id/progress` is for a page that looks each second: what it does, how long still, and the shortlist.
- `GET …/castings/:id` tells the passes, every take that was heard, with its answers, its notes and why it was left out.
- `GET` and `POST …/wishes`, `DELETE …/wishes/:id`; a wish without a moment holds for the whole game.
- `GET …/refusals`; `PUT` and `DELETE …/refusals/:moment/:file`, with `{ "why": "wrong" | "ugly" | "tiring" | "alike" }`.
- `POST …/sounds/:moment/words` answers a prompt changed by a wish, and makes nothing.
- `POST …/castings/:id/takes/:take/rescue` brings back a take that was left out.
- An agent does all of it with `yarn studio audition cast|castings|wish|words <game> …`, by its person's access.
- `yarn studio judge --for sound|music --brief <file> <audio>…` has any files heard, for work outside Audition.
- Access, privacy and the queue's silence about a private game are Audition's.
