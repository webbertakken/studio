# Casting words bench

Shows what the writer of a [casting](../../../../docs/specs/010-audition/castings.md) really writes: its questions, its
ideas and its rewrites, for invented moments that are each hard in another way (`moments.ts`). It asks the studio's
words model with the studio's own prompts, and reads the answers as the studio does. Read them as a sound designer would:

- Can each question be heard in one recording, and are all of them true of the same one?
- Is every idea still what the brief asks for, and is it another thing than the one before?
- Does a rewrite keep what was right?

**It spends neurons** from the account's free 10,000 a day: about 24 a call, 360 for all fifteen. Run it by hand only.

```bash
CLOUDFLARE_ACCOUNT_ID=<account> CLOUDFLARE_API_TOKEN="$(cat ~/.secrets/cloudflare-api-token)" \
  yarn workspace @studio/app exec wrangler dev --config scripts/casting-words-bench/wrangler.bench.toml \
  --port 8798 --ip 127.0.0.1                                   # in one shell: it lends its Workers AI binding
yarn workspace @studio/app casting-words                       # all fifteen
yarn workspace @studio/app casting-words boat.docks:questions harbour:ideas
```

`boat.docks+held` is the same moment with what a person kept, turned down and asked since in its brief.
A rewrite takes the questions and ideas of the same run, so ask for all three of a moment, or name an earlier run with
`--from <out file>` to have the very same ones written anew. The answers are kept, as they
came, in `out/<time>.jsonl` (gitignored).

## What it showed

Measured on 30 December 2026 with Mistral Small 3.1, 36 calls:

- **At temperature 0.9 the writer loses the thread**: 6 of 15 answers did not read, a waiting ferry
  was asked for footsteps and a bell, and its engine became a jangled chain and torn paper. Its makers recommend 0.15. At
  0.15 the same moment was asked about a low, steady diesel, and at 0.4 its eight ideas were eight engines.
- **Lines and not JSON**: one lost quote threw away eight good ideas. A line that went wrong now costs only itself.
- **It says first what is wanted**, in one line, and makes its questions from that: so they are true of one recording.
- **It forgets what is asked last.** The captions, asked for after ten questions, never came. The first line is the caption.
- **It takes a name for a sound.** Told that "Oak knuckle" was kept, it had oak knuckles knocked in five ideas of eight. Told
  that names are only names, it wrote eight different things. It still leaves out the second half of a sound in two
  parts, so the studio puts that behind it.
- **It asks for what another prompt forbids.** The songs may hold no rain, and yet a question asked for it, which no song
  could meet. Each prompt says itself what the game makes.
- **Left alone, every song had no beat** and the same drone behind it. With a pace in each way to differ, four songs are four.
- **A rewrite drifts.** An electronic song and an acoustic one both became piano and harmonica. Asked to say first what it
  changes, it leaves the rest as it was. What it changes is not yet what was missed: for "Is it slow?" it swapped the guitar.
- **An example of a rewrite helps sounds and not songs.** Two sounds that missed the wet wood and the rope got them, and one
  lost its rope for it. Two songs came back word for word, though the line before said what to change. Such an answer is
  asked for anew: the same words from the same noise are the same take.
- **It mixes up two ideas in one answer**: what it says of the first was missed by the second. Asked for one idea alone, and
  only for the words that go and those that come, it changed what was missed in four of four, and the rest cannot change:
  "at 60 beats a minute" became "at 52 beats a minute, each chord held for two bars". A call costs about 23 neurons.
