# Hosted models

Some of the models the benchmark chooses run at their makers' APIs rather than on the studio's own
graphics card. The studio Worker calls two **hosted providers**, Black Forest Labs (BFL) and
Replicate, directly: it holds their keys, submits each request, polls it to a finished picture,
stores the picture where a local worker's result would land, and costs every call against a monthly
**cap** per provider. The spend and the caps are visible in the studio settings, so a paid model is
as easy to use as a local one and can never run up a bill unseen.

Which model a role uses is chosen in [the model roles](../003-system-architecture/public-api.md);
this spec states how the studio runs the hosted ones.

## Providers

| Provider    | API                            | Key (Worker secret)   | Header                  | Billing                              |
| ----------- | ------------------------------ | --------------------- | ----------------------- | ------------------------------------ |
| `bfl`       | `https://api.bfl.ai/v1`        | `BFL_API_KEY`         | `x-key`                 | credits per task (1 credit = $0.01)  |
| `replicate` | `https://api.replicate.com/v1` | `REPLICATE_API_TOKEN` | `Authorization: Bearer` | per output picture (official models) |

- Keys are Worker secrets of the production and preview environments, set with `cf workers secrets update`
  from the operator's `~/.secrets/bfl-api-token` and `~/.secrets/replicate-api-token`, piped from
  the file and never printed. They never leave the Worker: no route answers with one, no log carries
  one.
- A provider without its key (local development, by default) is **not configured**: every call to it
  is refused (`no-key`), and the settings say so.
- Replicate is used through **official models** only (`POST /models/<owner>/<name>/predictions`),
  which bill per output picture and need no version pin. Input pictures are uploaded through its
  Files API and deleted once the call settles.
- In development only, `BFL_API_BASE` and `REPLICATE_API_BASE` point the Worker at another provider base (a
  fake one on loopback), so the whole path runs locally without paying. Every other environment ignores them.

## Production routes

A **production route** is how the studio runs a bench model in production: a model in the local
registry that the studio workers run (see [models-and-profiles.md](./models-and-profiles.md)), or a
**hosted route** at a provider. The **production route registry** (`PRODUCTION_ROUTES`, code in
`apps/studio/src/shared/hosted/`) maps a bench model id to its route and the modes the route takes.
A local route is as much production as a hosted one: "production" is where the studio runs a model,
never whether it runs on our workers or at a provider. A bench model without a route can be
benchmarked but not chosen (see [the model roles](../003-system-architecture/public-api.md)): it is "not
registered to run in the studio yet", the one wording every message and label uses
(`notRunnableMessage`). Every local bench model whose catalogue usage is `production` and that a
role may default to has a route to the registry model it was benchmarked with.

A role is only ever filled by a model the studio can run in its mode: `PUT` of a global default or a
game override refuses any other with `400` and that message, and the pickers show such a model but
never let it be chosen. A default saved before its route existed still resolves, and the run refuses
it by the same message (`planRun`, `no-route`).

| Bench model                      | Route                                    | Modes                   | Request shape |
| -------------------------------- | ---------------------------------------- | ----------------------- | ------------- |
| `lama`                           | local `lama-removal`                     | removal                 | local         |
| `flux2-klein-4b`                 | local `flux2-klein-4b-removal`           | removal, edit           | local         |
| `qwen-image-edit-2511`           | local `qwen-image-edit-2511`             | removal, edit           | local         |
| `qwen-image-edit-2511-lightning` | local `qwen-image-edit-2511-lightning`   | edit                    | local         |
| `ideogram-4.6-dev`               | local `ideogram-4.6-dev`                 | removal, edit           | local         |
| `z-image-turbo`                  | local `z-image-turbo-q4_k_m.gguf`        | generate                | local         |
| `qwen-image-2512`                | local `qwen-image-2512`                  | generate                | local         |
| `flux-3`                         | `bfl` `flux-3-image`                     | removal, edit, generate | box rows      |
| `flux2-klein-9b`                 | `bfl` `flux-2-klein-9b`                  | removal, edit, generate | instruction   |
| `flux2-klein-4b-api`             | `bfl` `flux-2-klein-4b`                  | removal, edit, generate | instruction   |
| `flux-kontext-pro`               | `bfl` `flux-kontext-pro`                 | removal, edit, generate | instruction   |
| `flux-fill-pro`                  | `bfl` `flux-pro-1.0-fill`                | removal, edit           | masked fill   |
| `flux-erase`                     | `bfl` `flux-tools/erase-v1`              | removal                 | masked erase  |
| `gemini-nano-banana-2-1`         | `replicate` `google/nano-banana-2.1`     | removal, edit, generate | instruction   |
| `gemini-nano-banana-3`           | `replicate` `google/nano-banana-3`       | removal, edit, generate | instruction   |
| `gemini-nano-banana-3`           | `replicate` `google/nano-banana-3`       | removal, edit, generate | instruction   |
| `qwen-image-edit-2511-replicate` | `replicate` `qwen/qwen-image-edit-2511`  | removal, edit           | instruction   |
| `gpt-image-2-5-flare`            | `replicate` `openai/gpt-image-2.5-flare` | removal, generate       | instruction   |

Adding a route is a code change beside its request shape: a route the studio cannot build a request
for is not a route.

## Requests

A hosted call makes one difference (one drawn selection) or one base picture. A selection gives its
**box** (the shape's bounding box, normalised), its **instruction** (for a removal, "remove the
<object>" from the region's object name; for a change, the selection's instruction) and its **mask**
(the editor's rendered mask, white where the picture may change). Each request shape says the same
words the benchmark says, so production gets what was measured:

- **instruction**: the base picture and one prompt, "Make exactly this one change to the picture:
  <instruction> (in <where> of the picture)", followed by the benchmark's keep-everything-else
  sentence; `<where>` names the box's third of the picture ("the top left", "the centre").
- **box rows** (FLUX 3): the base picture, the lab's edit rules and one box row: the box on BFL's
  1000 grid as the source box, the instruction as its description, and no target box for a removal
  (the same box for a change); `resolution` `1k`, `grounding` off.
- **masked fill**: the base picture, the mask and what the masked area shows afterwards: for a
  removal, the plain surface around it continued with nothing standing on it; for a change, the
  instruction.
- **masked erase**: the base picture and the mask; removals only.
- **generate**: the prompt verbatim, at 4:3 (1184 by 880 where the endpoint takes a size).

A request the shape cannot make (a removal to a generate-only route, a masked route without a mask,
a removal without an object name) is refused before anything is sent (`invalid-request`).

## Calls

A **hosted call** is one paid request, a row in `studioHostedCalls`: its provider, bench model and
endpoint, mode, game, who asked, its maker (as a job keeps it), the asset it fills, its estimate and
cost, the provider's task id and polling address, its status and error, and its times.

| Status      | Meaning                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| `refused`   | Never sent: `no-key`, `cap-reached` or `invalid-request`; costs nothing |
| `submitted` | The provider accepted it and is working; its estimate is reserved       |
| `succeeded` | The picture is stored; the cost is settled                              |
| `failed`    | The provider rejected it, ended without a picture, or it timed out      |

- `submitted -> succeeded` when a poll finds the picture and it is stored.
- `submitted -> failed` when the provider ends without a picture (a moderation, an error),
  or when a submitted call is still unfinished 15 minutes after it was sent (`timed-out`, its estimate kept) (default).
  A picture that cannot be downloaded or stored is retried on the next poll until then, never dropped.
- A submission the provider answers with an error fails at once; one that never got an answer (the
  network dropped) fails `unreachable` with its estimate kept, since the provider may have started
  it.
- `refused`, `succeeded` and `failed` are final.
- A refused call is stored as a row with cost 0, so the panel counts and lists refusals (default).

## Costing

- Every call carries an **estimate**, the route's listed price for its mode on the day it is sent
  (replaced by the provider's own quote when BFL answers the submission with one), and a **cost**,
  settled by the provider: BFL's settled credits (the poll's `cost`, else the submission's), zero
  when BFL refunds a task that ended without a picture; Replicate's listed price on success and zero
  on failure. A call that fails `unreachable` or `timed-out` keeps its estimate.
- Listed prices are dated: FLUX 3 Image edits cost $0.024 until 8 October 2026 15:00 UTC and $0.048
  after. The price table is the one place a price changes.
- Money on calls is US dollars; caps are euros, converted at 1 USD = 0.92 EUR, the benchmark's rate
  (default).
- A provider's **spend** in a month is the sum, over its calls sent in that calendar month (UTC), of
  each settled cost, or the estimate while a call is still submitted.
- The FLUX 3 estimate doubles on 8 October 2026 15:00 UTC for every mode; BFL's settled credits are the cost (default).

## Caps

- Each provider has a **monthly cap** in euros, stored in `studioHostedProviders`: €10 for BFL and
  €5 for Replicate at first. Only an admin changes a cap, to a whole number of cents from €0 to
  €1,000; every change records who and when, and is logged with the cap before and after.
- A call is refused `cap-reached` when the provider's spend this month plus the call's estimate
  would exceed the cap. The check and the reservation are one statement, so two calls at once can
  never together cross it.
- A settled cost above its estimate can leave the spend slightly over the cap; every later call is
  then refused until the month turns or an admin raises the cap.

## Polling

- The studio pulls, as it does for local jobs: every photo-set read that reconciles its in-flight jobs asks the gateway
  for each hosted call's state, and the gateway polls the provider at most once every 3 seconds per call (default).
  The editor treats a submitted hosted call like a running local job.
- The studio's existing `*/5` cron (production only) sweeps every call still submitted, so a result
  lands even when nobody has the editor open (BFL's result addresses expire after about ten minutes,
  Replicate's after an hour).
- Polling adds no binding: no Durable Object, no new cron.

## Results

A finished picture is downloaded, decoded and re-encoded as WebP (quality 92,
`HOSTED_RESULT_WEBP_QUALITY`) (default) in the Worker, and stored through the versioned asset storage under the asset
the caller named.
For a Find the Differences job that is `findTheDifferences/image/<jobId>`, exactly where a local worker's result lands,
so the editor aligns, clips and composites a hosted patch like a local one.

## Settings

The studio's global **Settings** section (`/settings`, in the header beside Jobs, Workers and
Models) shows **Hosted providers**, one card per provider:

- whether its key is configured;
- the spend this month in euros (with dollars beside it), the cap and a meter of spend against cap;
- the calls this month, how many were refused and how many failed;
- the last 10 calls per provider: when, which model, the status with its reason, and the cost (default).

The provider's own words for a failure can repeat the prompt: they are told with the run alone, to whoever may read it
(public-api.md, Private projects), never in this list, which leaves out a call's id too.

Every studio member sees the section; only admins change a cap (the field and Save are theirs
alone). It shows "No spend this month" for a provider without calls, placeholder cards while
loading, and an error with Retry when it cannot load.

## Rules

- Every submission, settlement, refusal and failure is logged with the scope `ftdHosted`: refusals
  and failures as degraded, with the provider, model, call and reason.
- Tests and verification never call a real provider: the provider clients sit behind a port that
  tests fake, and local runs use the fake provider. A real call in production happens only through
  the run-a-role service ([playground.md](./playground.md#running-a-role)), started by an operator
  in the editor or the Playground.
- A private studio source (a master, a mask) is sent to a provider only as the input of its own
  call, and Replicate's copy is deleted when the call settles.

## Limits

- A submit is at most 4 subrequests (two Replicate uploads, one send) plus 3 D1 statements; a poll is 1 subrequest;
  a settle at most 1 download, 2 R2 writes and 1 cleanup per upload.
- The sweep advances at most `HOSTED_SWEEP_LIMIT` (20) calls per cron run: under 120 subrequests,
  within the 1,000 a paid Worker invocation allows.
- Transcoding a 1184 by 880 picture costs a few hundred milliseconds of CPU, inside the 30 s budget.

## Edge cases

- An unknown model, a local route or a mode the route does not take answers `invalid-request` and stores no row:
  a programming error at the caller.
- A send that throws fails `unreachable` at its estimate; a poll that throws,
  answers non-JSON or answers 500 or more stays `submitted` with a transient log.
- A failed cleanup of a Replicate upload logs transient and leaves the call's status unchanged.
- A call in flight as the month turns stays in the month it was created in.
- Concurrent submits near the cap: the single-statement reserve admits only what fits.

## Decisions

- **The Worker calls the providers.** Keys stay in Cloudflare and every paid call passes one
  gateway, which is the only place spend is counted, so the cap holds for every caller.
- **Pull, with the cron as a backstop.** The editor already reconciles jobs on every read, so a
  hosted call is polled the same way and needs no Durable Object alarm (a new billed binding); the
  existing cron catches calls nobody is watching before their result addresses expire.
- **Reserve before sending.** The estimate counts the moment a call is accepted for sending, so a
  dropped poll or a crash cannot let spend slip past a cap.
- **One call per difference.** A hosted call is paid, so one generate of a selection makes one call,
  where the local generative remover makes several seeded candidates.
- **No text-only language model, for now.** The studio routes no text model, hosted or local
  ([language models](./models-and-profiles.md#language-models)); vision-language models are allowed.
- **Routes live in code.** A route is only runnable with its request shape, which is code, so the
  registry sits beside the shapes; the benchmark's catalogue names models and the registry says
  which of them the studio can run.
