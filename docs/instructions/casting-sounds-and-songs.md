# Casting sounds and songs

How any game gets its sounds and its music through the studio: the agent of the game describes what is heard, the studio
makes and hears many, a person chooses from the few that are good, and the game takes the files. The example is "Harbour
Lights", a game that does not exist. What a casting does stands in [castings.md](../specs/010-audition/castings.md), the
sheet in [audition.md](../specs/010-audition/audition.md).

Commands run in a checkout of this repository. `yarn studio help audition cast` explains one, `--json` answers for a program.

## 1. Get in

1. `yarn studio auth status` says whether you are signed in; `yarn studio auth login` prints a link for your person to approve.
2. In a sandbox `~/.secrets` cannot be written to. Name a file of your own, outside any repository, for this and every later
   command: `export STUDIO_TOKEN_FILE=~/.cache/studio/agent-token`. It is made for you alone to read; one that
   others can read is refused. Never print it.
3. `yarn studio audition games` lists the games your person may open. "chooses" or "owns" lets you cast.
4. Is the game not there? Ask its owner to add it on the Audition page: that shows its key, once, and an agent cannot make one.
5. The key lies outside the repository, as `~/.secrets/studio-audition-harbour-lights-key`. Never print it.

## 2. Write the sheet

1. Read the fields in `apps/studio/src/shared/audition/cueSheet.ts`; an unknown one is refused by its name.
2. Have the game's own code make the sheet, by one command in its repository, so that it never drifts from the game.
3. Write `about` (what the game is, what its world is made of) and `sound` (how it should sound, and never should).
4. List every moment something is heard: `id`, `name`, `group`, and `when` it comes, in one sentence a stranger understands.
5. Give a moment with a sound its `seconds` at most, `heard` (what a player should hear), and `plays` (how often).
6. Name one `family` for sounds that are heard close together, so that each is told apart by ear.
7. Give a place with music `lasts`, `loop`, `songs` (how many it wants), `theme` and `setting`.
8. Write in `hint` what your person has already said he wants or refuses, in his words.
9. Write in `waits` what a moment still waits for in the game; nothing is made for it by itself.
10. Add a `picture` of the real moment, and a short silent `film` where you can: a sound is chosen beside it.

```json
{
  "cueSheetVersion": 1,
  "id": "harbour-lights",
  "name": "Harbour Lights",
  "about": "Ferries come in at night, and the player lights their way.",
  "sound": "Wood, rope and water; never a siren.",
  "groups": [{ "id": "night", "name": "The night" }],
  "moments": [
    {
      "id": "boat.docks",
      "name": "A boat docks",
      "group": "night",
      "when": "A ferry touches the quay and its rope is thrown",
      "sound": {
        "seconds": 0.6,
        "heard": "a soft knock of wood, then the rope lands",
        "plays": { "usual": 8, "most": 14, "per": "night" }
      }
    },
    {
      "id": "harbour",
      "name": "The harbour at night",
      "group": "night",
      "when": "From the first boat until the storm",
      "music": {
        "lasts": { "usual": 240 },
        "songs": 3,
        "theme": "A small harbour at night: brass, rain, lamplight",
        "setting": "Boats come in every half a minute, and a narrator speaks over it"
      }
    }
  ]
}
```

## 3. Push it

1. Name every file of the sheet by its bytes: `"files": { "pictures/docks.webp": "<sha256>.webp" }`.
2. `POST /api/v1/audition/push/look` with `{ "sheet", "files" }` answers every fault, what would change, and what is `missing`.
3. `PUT /api/v1/audition/push/files/<sha256>.<ext>` sends each missing file.
4. `POST /api/v1/audition/push` with the same body takes the sheet, whole or not at all.

```sh
curl -sS https://studio.takken.io/api/v1/audition/push/look \
  -H "Authorization: Bearer $(cat ~/.secrets/studio-audition-harbour-lights-key)" \
  -H 'content-type: application/json' --data @push.json
```

Push again whenever the game changes. A moment that is renamed says its old id in `was`, so that its choices follow it.

## 4. Cast

1. Begin with one moment, to see whether the sheet says enough: `yarn studio audition cast "Harbour Lights" boat.docks`.
2. Wait with one command: `yarn studio audition castings "Harbour Lights" --wait` ends when all are done.
   Sounds take minutes, songs half an hour and more; `--wait 1200` gives up after twenty minutes, and may be asked again.
3. Read what came of it: `yarn studio audition show "Harbour Lights" boat.docks`.
4. Look at the questions first: they are what the judge listened for. A wrong one means that the sheet says too little.
5. Look at what was left out, and why. Many "not good enough" at one question say what to ask for next.
6. Fewer than ten, or none? Mend `heard`, `when` or `hint` in the sheet, push, and `cast ... --anew`.
7. Then cast all that is open: `yarn studio audition cast "Harbour Lights" --open`, and wait again.
8. `--for sound` or `--for music` casts one kind alone.
9. Songs that you have already: file each with `POST /api/v1/audition/games/<game>/songs`, then
   `yarn studio audition cast "Harbour Lights" harbour --filed` has the judge hear them, put them in order, and make
   eight new ones from the best.
10. One that goes the wrong way: `yarn studio audition stop "Harbour Lights" boat.docks`. What it shows by then stays.

## 5. Steer

1. Turn what your person says into a wish, in his words: `yarn studio audition wish "Harbour Lights" "drier, less metal" --moment boat.docks`.
2. Leave `--moment` out for the whole game, and say `--for music` when he speaks of the songs.
3. Wishes and refusals reach the next casting: `yarn studio audition cast "Harbour Lights" boat.docks --anew`.
4. More like one of them: `yarn studio audition cast "Harbour Lights" boat.docks --from "Knot on wood"`.
5. What he turns down: `yarn studio audition refuse "Harbour Lights" boat.docks "Iron clank" --why ugly`.
6. A take that was left out and should not be: `yarn studio audition rescue "Harbour Lights" boat.docks 1c-3`.
7. See new words before anything is made: `yarn studio audition words "Harbour Lights" boat.docks --from "Knot on wood" --wish "softer"`.
8. `yarn studio audition wish "Harbour Lights"` lists the wishes, and `--take-back <id>` ends one.

## 6. Have a person choose

1. Give your person the link to the game's page: `https://studio.takken.io/audition/<game>`, with what waits there.
2. He hears the ten of a moment and the five songs of a place, takes what he likes, and settles it.
3. Never settle for him: a judge says that a sound fits its moment, and his ear says that it is good.
4. A place that wants more songs than stand there is cast again once some are in; the next ones belong with those.

## 7. Take the files into the game

1. `GET /api/v1/audition/pull`, with the game's key, answers all that is settled, by moment.
2. `GET /api/v1/audition/pull/sounds/<moment>/<id>` hands out a sound as he heard it: a WAV at its pitch, length and loudness.
3. `GET /api/v1/audition/pull/songs/<moment>/<file>` hands out a song, an MP3 as it was made. `level` is its loudness in LUFS.
4. All sounds stand at the loudness `heardDb` times their own gain: raise a moment's sounds by one number, to the loudness
   of those they replace. Play music by its `level`, so that every song is as loud as the others.
5. A loop is an MP3 too: go from its end into its beginning with a short crossfade, as an MP3 has a little silence at both.
6. Write the files into the game's repository as one change, with a list of each file's words, model, seed and `licence`.
7. Never load a file from the studio while the game is played.
8. Show "ACE Music", linked to https://acemusic.ai, where a player finds who made the game: every song's `licence` says so.
9. Push the sheet with `now`, what plays today. A `look` that answers no change says that game and studio agree.

## When something is wrong

- "It waits for a machine that can judge": no machine with the judge is on. `yarn studio workers list` shows them.
- "Judged by nobody": the studio has no judge for this. `yarn studio defaults get` shows the roles; its owner chooses one.
- "Today's words are spent": the writer goes on after midnight UTC by itself. Nothing is lost.
- "None of 48 sounds could be used": read why with `show`. "late" and "cut" mean that `seconds` is too short for what is asked.
- A game you know is there and "No game": your person has no access to it. Its owner gives that on the page.
