# Brainstorming words bench

Measures the words of [Brainstorming](../../../../docs/specs/008-brainstorm/brainstorming.md#words) on
Workers AI with the studio's real prompts and reader (`src/shared/brainstorm/`): validity,
milliseconds and neurons per call.

**It spends neurons** from the account's free 10,000 a day (a full run is about 200). Run it by hand
only, never in CI.

1. Start the bench Worker under PM2; its `ai` binding is always remote, so it needs the Cloudflare
   token and account in the environment:

   ```bash
   CLOUDFLARE_API_TOKEN=$(cat ~/.secrets/cloudflare-api-token) CLOUDFLARE_ACCOUNT_ID=<account> \
     pm2 start "yarn workspace @studio/app exec wrangler dev --config scripts/brainstorm-words-bench/wrangler.bench.toml --port 8799 --ip 127.0.0.1" \
     --name studio-brainstorm-words-bench --max-memory-restart 2G
   ```

2. Run the calls (by default ten `directions`, five `pictures`, five `ideas`), one at a time:

   ```bash
   yarn workspace @studio/app exec tsx scripts/brainstorm-words-bench/run.ts                  # the first model
   yarn workspace @studio/app exec tsx scripts/brainstorm-words-bench/run.ts --model second
   yarn workspace @studio/app exec tsx scripts/brainstorm-words-bench/run.ts --pictures 20 --ideas 10
   yarn workspace @studio/app exec tsx scripts/brainstorm-words-bench/run.ts --directions 0 --pictures 0 --ideas 0 --galleries 10
   yarn workspace @studio/app exec tsx scripts/brainstorm-words-bench/run.ts --model @cf/google/gemma-4-26b-a4b-it --no-think
   ```

   `--model` takes `first`, `second` or a candidate the Worker lists (`CANDIDATES`), so a replacement is measured
   before it is chosen; `--no-think` turns thinking off for a model that thinks (`chat_template_kwargs`).

   `--galleries n` runs n Galleries of four `angles` batches, each told the names before, and prints
   how many names are distinct. Each run prints a line per call, a summary per call and how many
   picture prompts invite lettering (with each one), and writes `out/<time>.jsonl` (gitignored).

3. Stop the Worker: `pm2 delete studio-brainstorm-words-bench && pm2 save`.

Record the summary in the daybook and in the spec's Words section.
