# Generation queue

The generation queue is the studio's single list of model-inference work: every image, LLM, speech,
sound, music or video job waiting for, running on, or finished by a local studio worker. It lives in the D1 table
`graphicsJobs`, so the queue survives Worker restarts and one table answers "what is the studio
doing" across every game and tool.

## Jobs

A job row is keyed by `(gameId, id)` and carries:

| Field                                                               | Meaning                                                                |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `status`                                                            | `JobQueueStatus`, below                                                |
| `kind`                                                              | `WorkerTaskKind`, one of `WORKER_TASK_KINDS`: `image` to `audio_judge` |
| `model`                                                             | A `studioModels.id`                                                    |
| `modelSource`                                                       | JSON `ModelSource` (files, engine, CLI defaults) for the worker        |
| `task`                                                              | JSON task payload the worker runs                                      |
| `profileKey`                                                        | Key into per-game settings; `default` when the job sets none           |
| `vramGbEstimate`                                                    | VRAM the job needs; workers with a lower threshold never get it        |
| `attempts`, `lastError`, `lastWorkerId`                             | Failure bookkeeping                                                    |
| `resolvedAt`, `resolvedBy`, `resolution`                            | A failed job marked resolved: when, by whom, why (below)               |
| `maker`                                                             | Who queued it: `member:<id>`, or `app:<id>` for an app's token         |
| `claimedBy`, `claimedAt`, `startedAt`, `completedAt`, `generatedAt` | Lifecycle timestamps                                                   |
| `prompt`, `generationMeta`, `resultJson`                            | What was asked, what the image reports, and JSON results               |
| `progressJson`                                                      | The stage its worker last named, while it is `claimed` (below)         |

Schema: `apps/studio/src/server/db/graphicsSchema.ts`. Wire types:
`apps/studio/src/shared/types/worker.ts`.

## States

`JobQueueStatus` is `pending | queued | claimed | done | failed`.

| Status    | Meaning                                                    |
| --------- | ---------------------------------------------------------- |
| `pending` | Waiting for an operator; workers never see it              |
| `queued`  | Visible to workers, unclaimed                              |
| `claimed` | Reserved by one worker and generating (`startedAt` is set) |
| `done`    | Output stored (R2 asset or `resultJson`)                   |
| `failed`  | Out of tries, cancelled, or unrunnable                     |

| From                | Trigger                                                                                                           | To        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- | --------- |
| (manifest job)      | `POST /jobs/promote`                                                                                              | `queued`  |
| (none)              | `POST /jobs/create`                                                                                               | `queued`  |
| any                 | `POST /regenerate`                                                                                                | `pending` |
| any                 | `POST /jobs/:id/retry` (attempts reset to 0)                                                                      | `queued`  |
| `pending`, `queued` | `POST /jobs/:id/cancel` (`lastError: Cancelled by user`)                                                          | `failed`  |
| `queued`            | The Durable Object's CAS claim for a worker                                                                       | `claimed` |
| `claimed`           | Multipart `/complete` or a `completeJson` frame                                                                   | `done`    |
| `claimed`           | Retryable `fail`, permanent reject, or socket drop, attempts remain                                               | `queued`  |
| `claimed`           | The same, its last try used or its second machine lost ([Trying again](#trying-again)), or a non-retryable `fail` | `failed`  |
| `claimed`           | Transient reject (`busy`, `paused`, `insufficient_memory`, `model_switched_off`); no attempt counted              | `queued`  |
| `queued`            | Offer attempted without `model`, `task` or `modelSource`                                                          | `failed`  |

Claiming, offering and failure handling are specified in [worker-pool.md](./worker-pool.md).

### A job's stage

- A worker may name the stage a `claimed` job is in ([stage progress](./worker-pool.md#stage-progress)).
- The row keeps the last one as `progressJson`: `{ "stage", "step", "steps", "at" }`, `at` the time it arrived.
- `JobProgress.read` answers it for a `claimed` job only, so a job that waits, ended or failed names no stage.
- Claiming a job clears it, so a second attempt never shows the stage of the first.
- `GET /jobs/all` answers it as `progress` on each row; Jobs says it beside a running job ("Refine, 2 of 3").

### Trying again

- A job whose attempt failed goes back to `queued` at once, twice. The third failure in a row makes it wait:
  `retryAt` says until when, and no machine is offered it before then.
- It waits 10 minutes, then an hour, then 6 hours (`RETRY_WAITS_MS`), three attempts each time. The twelfth failure
  is the last: `failed`. `attempts` counts on through the waits.
- Each failed attempt puts it last [in line](./worker-pool.md#a-jobs-place-in-line).
- While it waits it is `queued`, so whoever asked for it sees a job that waits, never a failure that later succeeds.
- A machine that frees or heartbeats idle takes it once it is due; nothing has to wake it.
- Jobs says when it is tried again, why it failed and on which machine; "Try now" queues it at once, Cancel ends it.
- A failure no other try could change (`fail` without `retryable`) is `failed` at once.
- So is a job whose machine went away without a word for the second time: it may be
  [what took the machine down](./worker-pool.md#a-job-that-takes-its-machine-down).
- Warm-up, verification and benchmark jobs never wait: a later answer is of no use to them.
- Failures of either kind are for an agent to mend: [mending failures](../../instructions/mending-failures.md).

## Ways in

All routes are under `/graphics/api` behind the studio auth (`routes/queue.ts`).

- **Manifest jobs.** A game's `generateJobs()` defines the full set of assets it needs. The Worker
  keeps a per-isolate cache per game (`getJobStore`) hydrated from D1 on first use; rows not yet in
  D1 are implicit `pending` jobs. `POST /jobs/promote` takes `jobIds`, composes each prompt with the
  manifest's `promptComposer` (or a `promptOverride`), resolves the model, builds the task and
  persists the row as `queued`. `game` defaults to `game-of-elements`.
- **Ad-hoc jobs.** `POST /jobs/create` accepts `model` plus a structured `task` of any kind and
  queues it directly (`gameId` defaults to `adhoc`). An unknown or disabled model answers `400`.
- **Retry and regenerate.** Retry points a run's input URLs ([Run inputs](#run-inputs)) at the studio's current
  origin (`RunInputs.at`), so a job queued before the studio moved
  fetches its picture from where it lives now. Retry re-bakes the task with the current per-game settings before
  queuing, so operators see their latest overrides. Regenerate returns jobs to `pending` for a new
  promote. Retry, cancel and regenerate look jobs up in a game's manifest job store (`game` defaults
  to `game-of-elements`), so they answer `404` or skip for ad-hoc, verification and differences
  jobs.
- **Verification jobs.** `POST /models/:id/verify-run` queues a minimal job under
  `gameId = '_verification'` (`VERIFICATION_GAME_ID`); its completion stamps the model's
  `liveCheckJson`. See [models-and-profiles.md](./models-and-profiles.md).
- **Connected apps** queue through the public API: `POST /api/v1/generation/jobs/create` with the job's id, its
  project, model and task, and a `deliverTo` naming the app's destination for its file; a role run is
  `POST /api/v1/generation/runs` ([connected apps](../006-connected-apps/connected-apps.md)). A job's inputs that
  are private to the app are fetched by the worker from the app's own URLs, the unguessable job id as the
  capability.
- **Brainstorming's pictures** ([brainstorming](../008-brainstorm/brainstorming.md#pictures)) are image jobs under
  the game id `brainstorm`, each job's id the picture's id. A lens's six pictures, or an idea set's
  three, are queued together by `enqueueGraphicsJobs` (one D1 batch, then one `notifyJobCreated`
  each); `enqueueGraphicsJob` is that function with one job, so both take one path. When the
  operator moves to another base query, that operator's `brainstorm` jobs still `queued` for other
  queries are set aside: `failed` with `lastError = 'Superseded'`, so the workers serve what is on
  screen; **Make picture** queues one again with a fresh seed.
- **Model conversions.** `POST /model-conversions` queues one validated `model_convert` job for a
  game, model `tf2onnx`, and `GET /model-conversions/:id?game=` reads its status, its report and
  its file's asset path ([model conversion](./model-conversion.md)).

Every route that queues work pings the Durable Object (`notifyJobCreated`) after persisting, via
`executionCtx.waitUntil`, so a free worker is offered the job within milliseconds.

### The most a job may ask

A machine reserves memory by the numbers of its task, so one absurd number takes a whole worker down. `POST /jobs/create`
holds a task to these (`taskSizes.ts`) and answers `400` with the reason. Every other way in fills the numbers in itself,
or keeps them within these. A worker refuses the same, for good.

| What                           | At most                                           |
| ------------------------------ | ------------------------------------------------- |
| A side of a picture or a video | 8,192 pixels                                      |
| A video                        | 60 seconds                                        |
| Text said in one speech job    | 10,000 characters                                 |
| A sound                        | what its model says, and never beyond 120 seconds |
| A song                         | what its model says, and never beyond 600 seconds |

A sound that comes with a job (`initAudioUrl`) is held to what a machine reads (`WavHeader`): 8,000 to 192,000 samples a
second, 1 to 8 channels, and no more sound than the file holds.

## Task composition

For manifest jobs, `buildResolvedImageTask` (`imageTaskResolver.ts`) starts from the manifest's
per-job defaults (`imageTaskBuilder.buildImageTask`) and, when a `studioGameSettings` row exists for
`(gameId, profileKey)`, layers model defaults, then profile settings, then per-game overrides on
top, and may switch the model to the binding's. `initImageAsset` resolves to the public
`latest.<ext>` URL of a sibling asset, which becomes `task.initImageUrl` for image-to-image. The
composed `task` and its `modelSource` are stored on the row, so an offer never recomputes them.

## Run inputs

- A run's own files, the picture its maker put in, an edit's mask and the sound another one is varied from, are private: they lie at
  `<project>/run-inputs/<run id>-<input>-<key>`, the key random and each input's own (`RunInputs`).
- Its worker fetches one, without a credential, from `/api/v1/playground/run-input/<run id>/<input>-<key>`, while the job
  is `queued` or `claimed`. No other route serves it to anybody but its maker.
- Only the worker is told that address. The run's id does not lead to it, a job's `task` is read without it, and a
  worker's error is stored without it.
- The takes of a hearing are inputs too. They stay where they lie: the address of each,
  `/api/v1/generation/run-input/<job id>/<key>/<where it lies>`, opens a file only when the job's own task names it.
  So a hearing is asked for at `POST /generation/hearings` alone, and `POST /jobs/create` refuses one.
- An input stored without a key is served only to a job whose row keeps no maker; queuing its id anew never opens it.

## Completion

- **Binary results** (image, audio, video, a mesh's GLB, an SVG run's drawing, a conversion's ONNX file) arrive at
  `POST /workers/:id/jobs/:jobId/complete` as multipart. The route checks ownership, size and
  what the file is ([Asset files](../003-system-architecture/public-api.md#asset-files)), uploads through `uploadAsset` to the manifest's
  `assetName` (or `<gameId>/<kind>/<jobId>` for ad-hoc jobs; a project in `UNVERSIONED_PROJECTS`,
  `brainstorm` or `audition`, is written with one R2 put to its `latest` key, `putLatestAsset`, with no versions), a
  warm-up job (game id `_warmup`, [brainstorming](../008-brainstorm/brainstorming.md#speed)) stores nothing, stores the form's `generationMeta`
  (refused past 1 MiB with `413`; a conversion's must be its report naming the file, else `422`; a song's is
  its plan, which Make: Music keeps on its row as the song lands)
  or else the PNG's generation metadata,
  marks the job `done` and clears the worker's `currentJobId` in one D1 batch, and calls
  `notifyJobCompleted` so the same worker is offered the next job. Its `queue:complete` log carries
  how long the completion took (`durationMs`) and how long its storage took (`storageMs`).
  The same split reaches the Worker's logs as the trace `studioQueue` "job completed": `claimMs`,
  `formMs`, `storageMs`, `batchMs` and `totalMs`, with the job, worker, game and byte count.
- **Storing a file waits three times.** `uploadAsset` reads the asset's `_meta.json`, writes the version and `latest` at once,
  then records the version. The record comes last, so a recorded version always has its files. The worker's next job
  waits for all of it, so each wait here idles a machine. A file of `brainstorm` or `audition` waits once, as
  those projects keep no versions. It counts most for a sound: a machine makes one in 2 to 4 seconds.
- **JSON results** (LLM, speech-to-text, hearings) arrive as a `completeJson` frame on the worker socket and
  land in `resultJson`.

## Reading the queue

- `GET /jobs` lists one game's manifest jobs merged with their D1 state (filterable),
  `GET /jobs/:id` and `GET /jobs/:id/prompt` show one, `GET /stats` counts by status
  (`countQueueStats`), and `GET /activity` returns `generating` and `recent` (up to 50) for the
  per-game activity strip; the global sections show the same across games from `GET /jobs/all` (the
  global activity strip).
- `GET /jobs/all` reads `graphicsJobs` raw across every game, so ad-hoc, verification and
  differences jobs are visible in the global Jobs section. It leaves resolved failures out;
  `resolved=include` lists them too and `resolved=only` lists them alone. It answers the newest first, `limit` of them
  (1 to 500, the default) from `offset` on; `status` takes several states, separated by commas. Each row names the
  machine that last took it (`lastWorkerId`), which a failed attempt keeps.
- `GET /jobs/counts` counts the whole queue, with the filters of `/jobs/all`: one count for each project, state and last
  machine. A list never says how many jobs there are; this does. It counts what the caller may list, so another's
  [private job](../003-system-architecture/public-api.md#private-projects) counts only while a machine is busy with it.
  The index `graphicsJobsCounted` holds all it asks, so a count reads no job itself.

- `lent=include` adds the [lent runs](worker-pool.md#lent-runs) of the machines to both, in their place by time.

### The board

- `GET /jobs/board` answers what Jobs draws by machine: `{ now, runs, next, waiting }`. Each open page asks every 5 seconds.
- `runs` holds each run that ran at any moment of the last hour, lent ones too, with its machine, its state and its times, up
  to 600 of the queue's own. `now` is the studio's clock, which all of it is drawn by.
- `next` names the first five that wait, in the order they wait. A machine may take another one first, as it stays with a
  model it holds. `waiting` counts them all, those that wait for a later try too.
- It reads that hour and the head of the queue by their indexes (`graphicsJobsWaiting`, migration 0056), never the whole queue,
  and sends at most 140 characters of a run's words.
- A failed attempt keeps when it failed and not when it began, and an attempt that is tried again leaves no run behind.
- Another's [private job](../003-system-architecture/public-api.md#private-projects) is a private run there, also once it
  ended, for that hour.

## Resolved failures

A failed job stays in the queue as the record of what went wrong. Once its cause is fixed, or it was
no fault (superseded by a newer run, a model since retired), it is marked resolved, so the failures
left in the lists are the ones still to look at.

- `POST /jobs/resolve` takes `ids` (1 to 500) and a `reason` (1 to 500 characters) from any member.
  Each failed job not yet resolved keeps `status: failed` and gains `resolvedAt`, `resolvedBy` (the
  actor's label) and `resolution` (the reason). The answer names the jobs `resolved` and those
  `unchanged`: not failed, resolved already, or unknown.
- Resolving is not a state: `status` still says `failed`. Every way a job is queued again (retry,
  `POST /jobs/create` or a run with the same id) clears the three fields, so its next failure shows.
- Nothing is deleted. `GET /jobs/all` leaves resolved failures out unless asked: Make never shows them;
  the Jobs page shows them behind its "Show resolved failures" switch, which opens Failed (`/jobs?state=failed&resolved=true`),
  read with `resolved=include`, each with who resolved it, when and why; `yarn studio jobs list --resolved include|only` lists them, `yarn studio jobs show` finds
  them, and `yarn studio jobs resolve <id>... --reason <why>` marks them.

## Decisions

- **One queue for every kind and every game.** Graphics, differences, verification and ad-hoc work
  share `graphicsJobs` and the same worker pipeline, so a new tool reuses dispatch, retries and
  observability instead of building its own.
- **D1 is the queue's single source of truth.** In-memory job stores are caches rebuilt from D1, and
  the realtime channel only says "refetch", so no state can diverge between isolates.
- **Tasks are composed at enqueue time.** Baking `task` and `modelSource` onto the row makes an
  offer a cheap read and makes the worker see exactly what the operator configured at that moment.
- **Game tools reconcile by pulling.** A game module maps its own records to queue jobs and checks
  their status when it is read, so the shared completion route never learns about any one game.
- **Binary results stay on HTTP.** Multipart upload streams straight into R2, which does not fit
  WebSocket frames; everything else a worker says travels on its socket.
