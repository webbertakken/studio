# Casting words bench

Shows what the writer of a [casting](../../../../docs/specs/010-audition/castings.md) really writes: its questions, its
ideas and its rewrites, for five invented moments that are each hard in another way (`moments.ts`). It asks the studio's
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

A rewrite takes the questions and ideas of the same run, so ask for all three of a moment. The answers are kept, as they
came, in `out/<time>.jsonl` (gitignored).

## What it showed

Measured on 30 December 2026 with Mistral Small 3.1, 20 calls:

- **At temperature 0.9 the writer loses the thread**: 6 of 15 answers did not read, a waiting ferry
  was asked for footsteps and a bell, and its engine became a jangled chain and torn paper. Its makers recommend 0.15. At
  0.15 the same moment was asked about a low, steady diesel, and at 0.4 its eight ideas were eight engines.
- **Lines and not JSON**: one lost quote threw away eight good ideas. A line that went wrong now costs only itself.
- **It says first what is wanted**, in one line, and makes its questions from that: so they are true of one recording.
- **It forgets what is asked last.** The captions, asked for after ten questions, never came. The first line is the caption.
