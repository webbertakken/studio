# Games: the machine and a person's word

Agents make what a game needs, by the game's own way of working. The studio shows that work as it goes, and lets a person
put in a word at any stop of any item, after which the machine goes on by itself.

The examples are of "Harbour Lights", an invented game ([audition.md](../010-audition/audition.md)).

## Words

- A **line** is one way of working of a game, told by the game: its stops in order, and which stop uses what of which.
- An **item** is one thing that a line makes: a picture, a creature, the sound of a moment.
- A **stop** is a place where an item gets a result. One agent may do several stops in one go; they are what is left
  behind, not turns that are taken.
- A **result** is what lies at a stop: the files, who made it (a session, a model, a program, a person), when, why, the other
  takes with the reason they fell, and the versions of the results that it was made from.
- A person's **word** is a choice or a wish:
  - A **choice** is a take that lies there. It is the result, marked as theirs, and no machine writes over it until they
    take it back.
  - A **wish** is words: what should differ, or none of these. The words are kept as said. What the machine makes for them
    stays the machine's, which may better it.

## What holds

- The studio knows no game's rules. Lines, prices and what follows are told by the game.
- Nothing waits for a person. No page counts what they might judge, and doing nothing is a full answer.
- What is not an item on a line is not drawn as one: rules, balance and releases stay with the game.
- Many small things made in one go (a batch of puzzles) are one item: the recipe and its batch.
- A person need not name the stop. They say what is wrong with what they see; the game finds where it came in.

## What follows from a word

- The studio keeps the word and what the game tells; the game works out what follows, as it alone knows its ways.
- A word is **said**, then **taken** by the game's keeper for a while at a time, then it **plays**, or is **refused** with the
  reason. Taking it gives a lease, which holds and ends it. One whose time ran out is nobody's: the page says so, another
  takes it, and the lease before it does nothing any more (`410`).
- The oldest is taken first, and while a choice is carried out its item has no other word, not even
  one that replaced it, until its keeper has heard so. A wish may take hours, and holds
  up nothing. A new choice at a place stands in the stead of an open one there.
- A word may be taken back until it plays. Whoever holds it hears so (`410`) when they next speak of it, and stops.
- It ends when the game says that the result plays, not when an agent took it.

What a game's keeper holds itself to:

- What does not hang on the word stays as it is, byte for byte.
- What plays goes on playing until the new one has passed every stop. An item that is thrown out leaves at once.
- An item is held against what stood: only what the word makes worse can stop it, never a rule that came later.
- A rule of count or taste yields to a choice, and the item says which. What only a person in person may allow stays so.
- A verdict on something that was changed meanwhile counts for nothing.

## Before the press and after it

- Before: which stops are made anew, by whom, how long by the line's own past rounds, and what players see until then.
  "Time not known yet" where nothing was measured. A choice that cannot stand says why, and what would fit.
- After: heard at once, then who has it, then that it plays. Each stands on the item.
- When it waits, it names what for: a round that runs, a free place, the owner's computer.

## How far a word reaches

- A word holds for its item. The wider form is offered beside it, in the person's own words: every item of its line from now
  on.
- A wide word looks forward: the game's own rules take it up, and what stands already is left as it is.
- The narrow word wins from the wide one.

## Who may see and steer

- The owner gives access, to a person: one game, or all games of a house, those that come later too. Nobody has it by default.
- What is given is to **look**, or to **look and steer**. Of two grants the one that gives more holds.
- A game may tell what its cue sheet is called, and the owner in person ties the sheet to the game's house. From then on who
  may look at the game may listen to it in [Audition](../010-audition/audition.md), and who may steer it may choose there:
  access is given in one place. A key alone opens no sheet.
- An agent may do what its person may, and never gives access. The studio keeps whether the person or their agent spoke.
- Taking access back holds at once, for the person's agents too.
- No access, no such game and a wrong id give the same answer: `404`. Counts and sentences about work leave the game out.

## Sounds

- A game's sounds and its music stand as lines beside its own: the moment, its takes, what was chosen, and whether the game
  took it. They are read from [Audition](../010-audition/audition.md), which keeps them; the game tells nothing for it.
- A moment has a row once something was cast or chosen there. A casting that runs says what it does, or what it waits for.
- A sound is **taken by the game** when the game pulled after it was settled. Until then the row ends before that stop, so that
  a choice that never reached the game is seen.
- A press leads to that moment in Audition: a sound is chosen by ear, among its takes.
- A sheet that is not tied to a house whose game names it is a game by itself.

## The game's half

- A **house** has one key and holds games: one house has many, another just one. The owner adds it, and sees the key once.
- The game's own repository has the command that tells and the keeper that takes. No frame, no manifest, no code of a game here.
- **Tell**: its games with their lines, how many agents are at it, and what follows from a choice and from a wish; then its
  items, each with a result at every stop. Pictures go first, by their bytes; what is not there is named.
- A game that keeps loose files reads them for this; no agent works otherwise. What it tells is kept whole or not at all.
- **Take**: the oldest open word of the games it names. A keeper asks every ten seconds (default). The one who directs a line
  hears a wish, so that agents never have two masters.
- **Hold** says who has it and how it stands; **end** says that it plays, or why not.
- A picture that no item names is cleared a day after it came.

## The routes

All under `/api/v1/games`.

| Route                                                                    | Who                 | What                                                                       |
| ------------------------------------------------------------------------ | ------------------- | -------------------------------------------------------------------------- |
| `PUT /tell/games`                                                        | a house's key       | its games and lines                                                        |
| `POST /tell/:game/files`, `PUT /tell/:game/files/:file`                  | a house's key       | which pictures are missing; one picture                                    |
| `PUT /tell/:game/items`                                                  | a house's key       | up to 50 items of a line, and which are gone                               |
| `POST /words/take`, `PUT /words/:word`, `POST /words/:word/end`          | a house's key       | take, hold and end a word                                                  |
| `GET /`                                                                  | who may look        | every game that is open to them, two items a line (default)                |
| `GET /:game?pages=`                                                      | who may look        | one game, twelve items of a line for each page, 20 pages at most (default) |
| `GET /:game/files/:file`                                                 | who may look        | a picture                                                                  |
| `POST /:game/lines/:line/items/:item/words`, `DELETE /:game/words/:word` | who may steer       | say a word, take it back                                                   |
| `GET` and `POST /houses`, `POST /houses/:house/key`                      | the owner in person | houses and their keys                                                      |
| `PUT` and `DELETE /houses/:house/people/:member`                         | the owner in person | access to one game, or to all of the house                                 |
| `PUT` and `DELETE /houses/:house/sheets/:sheet`                          | the owner in person | the cue sheet that is of this house's games                                |

- A game stands in an address by a random id. Its name stands in answers to those who may see it, and nowhere else.
