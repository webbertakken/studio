# Audio judges

A **judge** is a model on a worker that hears takes and says how well each fits what it is for, and what to change.
Audition's castings ([castings](../010-audition/castings.md)) are its first user; agents use it on any files they made.
The evidence behind these choices stands in [the research](../../research/audio-judges/).

## Words

- A **brief** is what a sound or a song is for, in words: the game, its world, the moment, what the person asked since.
- A **question** is one thing to listen for that can be answered by yes or no: "Is it a dry knock on wood?".
- A question **wants** `yes`, or `no` for what must not be heard: "Is there a voice?".
- An **answer** is the judge's probability of "yes", from 0 to 1.
- A **hearing** is one judge job: a brief, its questions and up to 64 takes.
- **Notes** are the judge's words about one take: what it heard, and one thing to change.

## How a judge is asked

- **Small questions, never a mark out of ten.** A general question makes an open model guess; 8 to 12 small ones do not.
- **The answer is read from the odds of the first word**, "Yes" against "No", never from written numbers.
- **Each take is heard alone.** Open models lose track of several clips in one prompt.
- **Every question counts.** A question the judge affirms of silence still tells one take from another. The hearing
  carries what silence gave, for whoever reads the answers; it is taken off nothing.
- **The judge never sees the words a take was made from.** It would believe them over its ears.
- **It describes a take before it reads the brief**, so that what it says it heard is not what it was told.
- **Every take is handed over at one loudness**, cut to where it sounds.
- **A song is heard whole**, from its beginning to its end, up to 290 seconds, in one go.
- What a judge cannot hear is measured: every open judge hears one channel at 16 kHz. The worker measures each take of a
  hearing as it reads it, so that nobody asks a model what a meter can tell. A song is an MP3, which the studio does not
  read. A sound is also checked by the studio, which trims and levels what it keeps ([gate](../010-audition/castings.md)).

## The job

- The kind is `audio_judge`, the engine `torch`, one pipeline a judge (`cliDefaults.pipeline`, `maxVramGib`).
- The task (`shared/types/audioJudge.ts`, mirrored in the worker's Rust types):

  | Field       | Value                                                                                     |
  | ----------- | ----------------------------------------------------------------------------------------- |
  | `kind`      | `audio_judge`                                                                             |
  | `subject`   | `sound` or `music`                                                                        |
  | `brief`     | words, at most 4 000 characters                                                           |
  | `questions` | 1 to 16 of `{ id, ask, wants }`; `ask` at most 200 characters                             |
  | `captions`  | up to 6 sentences that describe the wanted sound, for the likeness of sound and words     |
  | `takes`     | 1 to 64 of `{ id, url }` ([job inputs](./worker-pool.md)); at most 24 when they are songs |
  | `notes`     | for how many of the best takes the judge writes notes, 0 to 24                            |

- The result is JSON, sent as other JSON results are:

  ```jsonc
  {
    "judge": "qwen25_omni_judge",
    "silence": { "dry-knock": 0.31 }, // the answers silence gave, by question
    "takes": [
      {
        "id": "a1",
        "answers": { "dry-knock": 0.87 }, // the probability of yes, by question
        "likeness": 0.42, // of the sound and the captions, or null without captions
        "production": 6.8,
        "enjoyment": 5.9, // Audiobox Aesthetics, 1 to 10
        "print": "…", // the sound's embedding: 512 signed bytes, base64
        "heard": "A dry wooden knock.", // null unless notes were asked and it is among the best
        "change": "Make the tail shorter.",
        "measured": {
          "seconds": 0.62,
          "loudness": -19.4, // LUFS, over the whole
          "peak": -3.1, // dBFS
          "clipped": 0, // the share of its samples at full scale
          "startsAt": 0.01, // seconds until it sounds
          "endsUnder": 38.5, // dB its last 50 ms lie under its loudest 50 ms
          "highUnder": 21.3, // dB what lies above 8 kHz is under the whole; null when nothing is there
          "music": null, // of a song: { "bpm", "key", "loudest", "softest", "seam", "shape" }
        },
      },
    ],
    "seconds": 41.2,
  }
  ```

- Of a song, `loudest` and `softest` are the LUFS of its stretches of 3 seconds, at the 95th and the 10th place of a
  hundred; `seam` is how many dB its last and its first 50 ms differ; `bpm` and `key` are null when it has no clear one.
  `shape` is 200 whole numbers of 0 to 100: the loudest sample in each of 200 equal parts, against the loudest of all.
- A worker that does not measure leaves `measured` out, which reads as null.
- A take that cannot be read is `{ "id", "failed": "<why>" }`; it never fails the others.
- A job whose every take fails is refused for good.

## Any files

- `yarn studio judge --for sound|music --brief <file> <audio>...` has any WAV or MP3 files heard, for work outside
  Audition; `--json` answers the whole of it.
- Each file comes in by itself, at `PUT /generation/hearings/files/<sha256>.<ext>`, at most 40 MB, and opens for hearings
  of whoever brought it alone. `POST /generation/hearings` queues one hearing, `GET /generation/hearings/:id` reads it.
- Without `--questions` it asks a few general ones, which say less than those of a brief.
- Without a judge for the subject it is refused: `no_judge`.

## From answers to an order

The worker answers; the studio weighs (`shared/listening/`), so that a weight changes without a release of the worker.

- **Fit** is the mean over the questions of how far each is met, between 0 and 1: the probability of "yes", or of "no"
  where that is wanted.
- **Weakest** is the mean of the worst quarter of its questions: it tells which ideas are worth writing anew.
- **The score is a plain sum** of the numbers themselves, never of places within a hearing, so that takes of two passes
  can be compared by it. For a sound: `fit + 2 x likeness + 0.06 x production`. For a song:
  `fit + 2 x likeness + 0.2 x enjoyment`.
- The weights come from the benchmark, and stand in one table by the judge they were measured with and what it hears
  (`judgeWeights.ts`). A judge nobody has measured is weighed as the default is, which is a guess.
- **Good enough is a line on the sum**: 1.46 for a sound, 2.49 for a song. For sounds it is a weak one: it keeps 59 of 100
  takes made for a brief, and turns away 76 of 100 others. Without captions there is no likeness, so nobody says then
  which takes are good enough.
- **Production is no floor.** To drop the worst fifth by it cost 13 points on the right place (2 to 25), so it only
  weighs in the sum. What is silent, clipped, cut or static is turned away by plain measuring all the same.
- **Close scores are a tie.** A take nearer to the first of a tie than the judge's wobble, 0.03, stands as its equal: of
  such a pair the higher one is the better about 60 times in 100.

## A set that differs

- A shortlist is chosen as a set: the next take is the best one less its likeness to the nearest that is in
  (`0.7 x score - 0.3 x likeness`), by the takes' prints; at most two from one idea.
- Two takes are **too alike** when their prints are nearer than two tries of the same words usually are: from 0.95 on, as
  measured for sounds. For songs that is not measured, and the same line stands.

## The judges

- Two roles, `judge_sound` and `judge_music`, each with one default for the whole studio, which its owner chooses
  in person: the page of the [benchmark](#benchmark) has a button for the judge that it chose. An agent never holds the
  owner's role, so `yarn studio defaults set judge_sound <model>` is refused. A judge is a model of the registry of kind
  `audio_judge`; its pipeline's name ends in `_judge`, so another judge needs no release of the studio.
- Three candidates a role were benchmarked; the choice and its numbers stand under [Benchmark](#benchmark).
- A studio holds the counting judge from the start (`migrations/0040_seed_counting_judge.sql`), without a role: it hears
  nothing until the owner chooses it.
- Non-commercial weights are never used: Music Flamingo, Audio Flamingo, SongEval, MuQ, MERT and CMI-RM are out.

## Benchmark

- A benchmark tests a judge on cases whose truth is known, in this order of worth:
  1. **The owner's own ears**: what he took and what he turned down.
  2. **The right place**: sounds and songs made for one thing, among those made for others.
  3. **Planted faults and wrong words**: the same take spoiled in one known way, or beside the brief of another moment.
  4. **What people rated**: public sets whose licence allows the use.
- A judge must beat the simple rivals (length, loudness, brightness, chance) or it has shown nothing.
- The parts are never added into one number: a judge could hide deafness behind good taste.
- The matter is private and stands outside this repository. The agent of the studio's owner brings it in with
  `yarn studio benchmark push <folder>`: `results.json`, whose shape is `shared/listening/judgeBenchmark.ts`, and
  `audio/`, each take named by its bytes. Takes that are here already are not sent again, and a benchmark takes the place
  of the one before only once all its takes are here. `--dry-run` reads every take, says what would be sent and who reads
  it, and sends nothing.
- It lies under `_judge-benchmark/`, which no public route reads. `GET /generation/judge-benchmark` answers a member the
  numbers. Its cases (`…/cases/:test`) and takes (`…/takes/:file`) answer the owner and their agents alone.
- `yarn judge-bench` in `apps/studio` has a worker's judges hear the matter, take by take, and goes on where it stopped;
  `score` measures, `notes` tests a judge's words, and `results` writes `results.json` with the schema to check it by.
- One case in five is kept aside, by its id alone: the way of asking and the weights are chosen on those, and the scores
  are of the others.
- **The counting judge is the default for sounds and for songs.** For sounds it puts 78 % of pairs right on the right place,
  92 % on wrong words and 81 % on planted faults; for songs 86, 73 and 73 %. No model that talks beats it clearly on any
  of them, and Qwen2.5-Omni takes four times its memory. No judge tells what the owner
  will like better than taking the duller sound does.
- The Benchmarks page (`/benchmarks`, Sounds and Songs) shows for each role the judges side by side: what each passed,
  against chance and the simple rivals, how sure the number is, its time, its memory and its licence, and which is the default and why. Where the columns have
  no room they stand one under the other.
- **A number is so many right of ten, as a range**: a full dot is certain, a half one is perhaps. The range is the wider one
  of what was measured and of what so few cases leave open (Wilson's, on cases and never on takes), so it keeps its width
  when every case came out alike. As soon as the five of a coin are in it, it "may be luck" and has only outlines.
- A judge that heard a part of the cases has no full dot, so it never looks surer than one that heard them all.
- Each judge is weighed the way that suits it best, the chosen one by the studio's sum and any other by its answers alone,
  so that the page can answer whether there is a better one. Its number and the cases behind it are told by the same rule
  (`weighedBy`).
- The owner can open a case there, hear its takes and see what each judge said. A member sees the numbers alone.
