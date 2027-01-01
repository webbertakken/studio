# Worker pool

The worker pool is the set of local machines that run studio inference. Each machine runs the
`studio-worker` binary, which holds one WebSocket to the studio's `WorkerConnections` Durable
Object; the Durable Object pushes job offers the moment work is queued and routes everything a
worker says except binary uploads. The pool turns operators' own GPUs into the studio's only
inference capacity.

## Vocabulary

- **Studio worker**: the cross-platform Rust binary from the public
  [`webbertakken/studio-worker`](https://github.com/webbertakken/studio-worker) repository, with
  pluggable engines (`sd-cpp`, `llama-cpp`, `sa3-cpp`, `synthetic` and more). Its install and operations guide lives
  there.
- **Worker row**: a `studioWorkers` record (machine name, username, agent version, engine, VRAM
  total and threshold, `autoEnabled`, `autoStart`, `autoUpdate`, `startMinimised`, `authTokenHash`,
  `lastHeartbeatAt`, `currentJobId`).
- **Capabilities** (`WorkerCapabilities`, `apps/studio/src/shared/types/worker.ts`): what a worker
  reports on `hello` and every heartbeat, including `vramThresholdGb` (the most VRAM one job may
  use), `autoEnabled` (the operator's pause switch) and `taskKinds` (defaults to `['image']`).
- **Worker settings**: six facts a worker reports about its own install and its person, inside
  `capabilities` on `hello` and every `heartbeat`, and shown per worker in the Workers section:

  | Field            | Type                             | Meaning                                                                                                  | Missing (older worker) |
  | ---------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------- |
  | `agentVersion`   | string, required                 | the studio-worker version, such as `0.4.14`                                                              | (always sent)          |
  | `autoStart`      | boolean, required                | it starts with the machine                                                                               | (always sent)          |
  | `autoUpdate`     | boolean, optional                | it updates itself from its release feed                                                                  | unknown                |
  | `startMinimised` | boolean, optional                | its tray UI starts minimised                                                                             | unknown                |
  | `userPresence`   | `'idle'` or `'active'`, optional | whether the person at the machine is using it, from the OS input idle time; refreshed on every heartbeat | unknown                |
  | `onlyWhenIdle`   | boolean, optional                | experimental: take work only while the person is not using the machine                                   | unknown                |

  An optional field that is missing, `null` or not well formed (a boolean, or `'idle'` / `'active'`
  for `userPresence`) is stored as unknown (`NULL`) and never fails the frame; the Workers view
  leaves it out, and the dashboard reads it as `unknown`. The Workers table shows Version,
  Auto-start, Auto-update and Start minimised as `true`, `false` or `unknown`, the person's presence
  as `active`, `idle` or `unknown`, and Only when idle, labelled Experimental, as `true`, `false` or
  `unknown`; the jobs timeline's worker column header carries the same facts as its tooltip.

- **Machine id**: a stable, pseudonymous identifier of the computer a worker runs on, the same across
  reinstalls of the worker (see [machine id](#machine-id)). Reported as `machineId` in `capabilities`
  and on the registration request; stored on the worker row and the request.
- **Contribution**: the studio jobs a worker, or every worker on the same machine, completed, per
  kind (see [contribution](#contribution)).
- **Session**: the Durable Object's in-memory record of one connected worker (`SessionRecord`,
  `sessionStore.ts`), rebuilt from WebSocket attachments after hibernation.
- **Studio hold** (`paused` on the worker row, migration 0062): the operator's own control over a
  registered worker, separate from the worker-reported `autoEnabled`.
  `PATCH /graphics/api/workers/:id` with `{ "paused": true | false, "reason"?: text }` (admin only)
  sets it; `GET /workers` reports `paused`, `pausedAt`, `pauseReason` and `pausedBy`. A pause is a
  [withdrawal](../007-team/team.md): every actor but Webber in person gives a
  reason, and the studio refuses one without (`400 reasonRequired`, `withdrawal: 'pause'`) and
  changes nothing. The reason and the actor's label stay on the worker row while it is held, the way
  a set keeps its status note; pausing a held worker again replaces them and its `pausedAt`.
  Resuming takes an optional reason and clears all four. Both are audited (`workerPaused`,
  `workerResumed`, target `worker:<id>`, detail `{ machineName, reason }`). A held worker keeps its
  registration and its connection, may finish the job it already holds, and is offered nothing new
  by either dispatch path below. Pausing and resuming take effect on the live session at once (the
  route notifies the Durable Object at `/notify-worker-paused`, `notifyWorkerPaused` in
  `doClient.ts`), and a worker that reconnects while held comes back held: `hello` reads the flag
  with the token in `loadWorkerAuth`. Resuming offers the next fitting job straight away. It
  replaces deleting a worker that is merely slow or misbehaving, which also loses its registration,
  its queue place and its history. `yarn studio workers list`, `workers pause <id> --reason <text>`
  and `workers resume <id>` do the same from an agent shell
  ([agent access](../007-team/team.md)).
- **Offer**: the Durable Object's authoritative "you own this job" frame, sent only after a
  successful claim.

## Joining the pool

1. The worker files `POST /graphics/api/workers/register-request` and polls until an operator
   approves it in the Workers section (details in [studio-access.md](../007-team/team.md)).
   Anyone may ask, so every field that is kept has a length, the body holds at most 32 KB, and a network asks at
   most 10 times a minute. At most 50 computers wait at once, 5 of one network (default); the next is `429`,
   which a worker answers by asking again later. The owner's list shows 100 requests, those that wait first.
   A request that waited 7 days, or was turned away 30 days ago, is cleared; a computer still waiting asks anew.
   What the owner reads before letting one in is under [Which computer asks](#which-computer-asks).
2. It opens `GET /graphics/api/workers/:id/connect` with its bearer token. The route forwards the
   upgrade to the singleton Durable Object (`idFromName('global')`) at `/connect` with an
   `X-Worker-Id` header (`forwardConnect` in `doClient.ts`).
3. Its first frame is `hello` with the auth token, capabilities and the job it still holds, if any. The Durable Object checks the
   token hash, persists the heartbeat, answers `welcome`, broadcasts `workersChanged` and offers the
   next fitting job.

A second connection for the same worker id closes the first with `4003 duplicate_worker`. Any frame
other than `hello` on an unauthenticated session is a protocol violation.

### Which computer asks

A machine that is let in is handed members' words, pictures and voices, and its results are shown as the studio's own.
Every name in a request is the asker's own word, so the owner tells a computer by its code, never by its name.

- The studio-worker shows a code while it waits, and the request's row on Machines shows the same code and asks the
  owner to compare the two.
- The code is read from the request's id, which the studio hands only to the asker: each of the first eight bytes of
  the id's SHA-256, modulo 20, picks a letter of `BCDFGHJKLMNPQRSTVWXZ`, shown as `XXXX-XXXX`
  (`rr-00000000-0000-4000-8000-000000000001` reads `STXS-XWJG`). Both ends test that example.
- A studio-worker shows its code from version 0.4.69 on. An older one still joins: its row says that it cannot show a
  code, and Let it join asks once more, because an older version is as easily claimed as a name.
- The row says which town and country it was asked from, as Cloudflare places it, or that the place is unknown. A
  request that another Worker passed on, such as the former host, has no known place.
- The row says when the machine name or the label is that of a registered machine, whatever its case, spaces, width or
  unseen letters. A name that only looks alike is not noticed.
- "Same machine" is worded as the asker's claim ([machine id](#machine-id)).

## Wire protocol

Frames are tagged JSON (`apps/studio/src/shared/types/workerWs.ts`), validated strictly by
`parseInbound.ts`.

| Direction        | Frames                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------- |
| Worker to server | `hello`, `heartbeat`, `accept`, `reject`, `completeJson`, `fail`, `logBatch`, `readyForMore` |
| Worker to server | `progress` (optional, below)                                                                 |
| Server to worker | `welcome`, `offer`, `heartbeatAck`, `completeAck`, `failAck`, `error`                        |

### Stage progress

- A job made of several stages (a chained mesh model: `shape`, `refine`, `texture`) says which one it is in.
- The frame is `{ "type": "progress", "jobId", "stage", "step", "steps" }`: stage `step` of `steps`, counted from 1.
- `stage` is 1 to 40 characters; `step` and `steps` are whole numbers with `1 <= step <= steps <= 20`.
- The studio keeps the frame on the job with the time it arrived (`progressJson`) and tells its pages (`jobsChanged`).
- A job's progress is read only while the job is `claimed`; a new claim clears what an earlier attempt said.
- A stage named again keeps the time it was first named: a worker repeats its stage when it reconnects.
- A frame for a job the worker does not hold is ignored and logged (`studioDispatch`, "progress ignored"): the
  studio may have taken the job back while the worker still ran it.
- A malformed frame is a `protocol_violation`, as any other.
- `welcome` lists the optional frames this studio takes: `"accepts": ["progress", "lentRuns"]` (`WORKER_ACCEPTED_FRAMES`).
- A worker sends an optional frame only to a studio that lists it, because a studio closes the socket on an unknown frame.
- A worker that never sends `progress` is served as before; its jobs show no stage.

| Close code | Error code           | When                                                                                  |
| ---------- | -------------------- | ------------------------------------------------------------------------------------- |
| `4001`     | `auth_failed`        | Unknown worker or wrong token on `hello`                                              |
| `4002`     | `protocol_violation` | Malformed frame, unauthenticated frame, unknown job id (a `reject` of one is ignored) |
| `4003`     | `duplicate_worker`   | The same worker connected again                                                       |
| `4004`     | `worker_deleted`     | An operator deleted the worker                                                        |
| `1000`     | `internal_error`     | Heartbeat timeout and other server-side closes                                        |

`closeCodeForError` pairs each error code with its close code. `auth_failed` and
`protocol_violation` send an `error` frame before closing; deletion, replacement and heartbeat
timeouts close directly. `safeCloseCode` sanitises close codes echoed back to the runtime. The
runtime answers `ping` with `pong` without waking the object.

## Dispatch

- **Eligibility** (`pickWorkerForJob`, `candidateSelection.ts`): a worker may take a job only if it
  is not held by the studio (`paused`), is available for work (`isAvailableForWork`), idle,
  advertises the job's `kind`, and has `vramThresholdGb` at least the job's `vramGbEstimate`.
  Available for work means `autoEnabled`, [no other work holding its GPU](#a-worker-whose-gpu-is-held),
  and, for a worker that reports `onlyWhenIdle: true`, a
  `userPresence` of `idle`: while the person at the machine is `active` (or its presence is unknown)
  it is offered nothing, by either path below. The next heartbeat that reports `idle` offers it work
  again. A job it already holds is not taken back, whether the hold is the studio's (`paused`) or
  the worker's own (`autoEnabled`). Model names play no part: the offer carries a `modelSource`, so
  any worker can fetch and serve any model of a kind it supports. A worker that reports
  `modelEngines` takes a job only when the job's `modelSource.engine` is among them: every worker
  advertises every kind through its synthetic engine, which is no promise it runs the real engine
  (a worker whose convert engine cannot run, off Linux x86_64, was offered a `model_convert` job). A
  worker that reports no `modelEngines` (older versions) takes any engine, as before. A job whose task has an optional input an older worker would ignore (`initAudioUrl` of a sound) goes only to a worker whose `taskInputs` name it for the kind. A free worker
  looks through the 50 oldest jobs it can do: its kinds, its VRAM, its engines and the inputs it reads are part of the
  query, so jobs it can do nothing with never hide the ones behind them, however many they are. Whether a job that
  failed on it is left to others is asked of those 50; when that is so of them all, one more look passes over what failed
  on it lately. A look reads every queued job once, as they are put in order, and none that is over.
- **Turns** (round robin): among eligible workers, the one offered a job least recently wins; a
  worker never offered one goes first, then the earliest connection. The session stamps
  `lastOfferedAt` when it reserves a job and keeps it through hibernation, so a batch submitted one
  job at a time still spreads across every eligible worker instead of feeding the oldest connection.
- **Every dispatch explains itself.** `dispatchToBestCandidate` logs, at trace level
  (`studioDispatch`), the job, its kind and VRAM estimate, the worker chosen, and each worker's
  eligibility with its reason (`explainEligibility`: paused by the studio, not available for work,
  busy with a job, VRAM threshold under the estimate, does not take the kind), so a Workers timeline
  can be explained from the logs.
- **Job to worker.** `notifyJobCreated` (called after every enqueue) broadcasts `jobsChanged` and
  runs `dispatchToBestCandidate`. The notification states the job's `kind` and `modelSource` as its
  row holds them, since eligibility reads both. One that leaves either out is refused (400, logged
  as an incident), never dispatched as an image job any engine may take.
- **Worker to job.** `offerNextFor` runs on a `hello` that names no job, after every completion, failure or permanent
  reject, on `readyForMore`, and on any heartbeat that reports the worker idle while it holds no
  reservation. It takes the job the worker fits that has [waited longest](#a-jobs-place-in-line), jobs of
  [the model it just used](#a-machine-stays-with-its-model) first.
- **Another try, another worker** (`isLeftToOthers`): a job remembers each worker it failed on, and when (`failedOn`). A
  worker is not offered a job it failed in the last 30 minutes while another connected worker, one the job did not fail
  on, could take it, now or once it is free (held, unavailable, too small or without the engine does not count). The
  other picks it up as it frees, or on its next idle heartbeat.
  - When no other worker could, the same one tries again. What breaks on one machine then does not spend every attempt
    there.
  - A worker that declines a job has not failed it. The last worker of a job is no measure: a decline changes it, and on
    25 December four songs went to and fro between a machine that declined them and one that failed them.
  - The 30 minutes end the wait for a worker that is there and only ever declines.
- **Shared machines:** every machine makes every member's work, whosever the machine is, a private sound of
  `audition` too. So whoever sits at a machine can read the words of the job it makes. Whose a machine is stands in
  `studioWorkers.ownerUid` (migration 0027). The studio's owner sets it, no agent, on the machine's card or by
  `PUT /workers/:id/owner` with `{ "uid": member | null }`. It is a name on the card and decides no job.
- **Claiming** is an optimistic in-memory reservation followed by a D1 compare-and-set
  (`claimJobForWorker`: `status = 'queued' AND claimedBy IS NULL`). A lost race releases the
  reservation and tries the next candidate, up to five times. The reservation stops concurrent
  notifications from offering one idle worker several jobs.
- **Committing** (`commitOffer`) parses the row's `task` and `modelSource`. If `model`, `task` or
  `modelSource` is missing the job is failed with no retry and never offered; otherwise the worker
  receives `offer` and the UI receives `jobsChanged`. A job that is not offered after all frees the
  worker's slot at once, so its next idle heartbeat brings it another.

## Outcomes

| Worker says, or event                        | Effect on the job                                                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `accept`                                     | None (the claim already stands)                                                                                   |
| Multipart `/complete`, then the HTTP route   | `done`; `notifyJobCompleted` offers the next job                                                                  |
| `completeJson`                               | `done` with `resultJson`; `completeAck`                                                                           |
| `fail` with `retryable`                      | Attempt counted; [tried again](./generation-queue.md#trying-again), at once or later; `failAck`                   |
| `fail` without `retryable`                   | `failed`; `failAck`                                                                                               |
| `reject` with code `busy` or `paused`        | Back to `queued` with no attempt counted, and no immediate re-offer                                               |
| `reject` with code `insufficient_memory`     | The same, and the worker is [asked again later](#a-worker-short-of-memory), the longer it lasts                   |
| `reject` with code `model_switched_off`      | The same, and the worker is offered no job of that model for a while                                              |
| `reject` for any other reason                | Attempt counted, as a retryable failure; the next job is offered                                                  |
| Socket closes while holding a job            | Attempt counted, as a retryable failure, or [the job's end](#a-job-that-takes-its-machine-down); `workersChanged` |
| `hello` names the job it still holds         | Claim [given back](#a-job-in-flight-across-a-reconnect), attempt uncounted                                        |
| Socket already closed when the offer is sent | Same release at once (`transient` log), since its close may be past                                               |
| Operator deletes the worker                  | Back to `queued` with no attempt counted, and offered to other workers                                            |
| Worker idle, D1 still holds its claim        | See [stale claims](#stale-claims): back to `queued`, or failed after a day                                        |

A handler acts on the session as it is after its awaits, never on the copy it began with. A job's
end (`endJob`) frees the worker's slot only while the slot still holds that job. An offer
(`offerNextFor`) reads the slot afresh before it reserves. A stale copy written back once wiped an
offer made meanwhile: the worker's accept of it was "unknown", and its session was closed.

A session whose socket closed during an await has ended, and no handler writes it back: a worker that
went would stand among the connected ones until the sweep, and every job offered to it would lose a
try. What the handler claimed for it goes back on the queue.

A heartbeat also patches the session as it is after its D1 write. Writing back its earlier copy kept
a rejected job on PCWebber's slot, and the worker was offered nothing for 15 minutes.

### A slot the worker no longer holds

An offer can be lost: the worker never took it, yet the session's slot still holds it, and the idle
self-heal never runs while the slot is taken. A worker that reports itself idle on two heartbeats in
a row, while the slot holds an offer older than a minute (`HELD_OFFER_GRACE_MS`; a heartbeat sent
before the offer arrived says idle too), has the offer released:

- the job goes back to `queued` with no attempt counted, since the worker never ran it;
- the slot is freed, and the next job is offered;
- a `degraded` log ("released an offer the worker no longer holds") names the worker, the job and
  how long it was held.

A worker reporting the job it holds keeps it, however long it runs.

A worker can also be slow to answer an offer while heartbeating idle: PCWebber took 88 seconds to
refuse one while it loaded a model. The studio has released that offer by then, so the late `reject`
is ignored with a `degraded` log ("late reject ignored"); the socket and the slot's current offer
stay. Any other frame naming a job the session does not hold stays a protocol violation.

`insufficient_memory` is a worker refusing a job that does not fit next to the models it holds
loaded (the worker's memory admission). The job is not at fault, so it waits for a worker with room
([a worker short of memory](#a-worker-short-of-memory)).

`model_switched_off` is a worker refusing a model its operator has not switched on (a sound or music model is
where that operator accepts its licence; any other model only when switched off). The worker stops
announcing a kind or model the moment it is switched off, so this reject is a race or a model the
operator never switched on. The session remembers each model it refused (`refusedModels`, kept in
its attachment) and neither dispatch path offers that worker a job of a refused model, so the job
waits for another worker rather than being offered back on every idle heartbeat. The session
forgets a refusal when the worker's announced `taskKinds`, `modelEngines` or `supportedModels`
change (a switch flipped on is announced at once), when it reconnects, or after
`REFUSED_MODEL_TTL_MS`, 10 minutes (default). Each dispatch log names the refusal as the reason.

A completion also stores the prompt the worker reports it ran over the job's `prompt` column, so
`prompt` is never a job's identity: a module that needs to know what a job is (Word Games' clue jobs
read their stage) reads the stored `task`, which nothing rewrites.

Workers without a reject `code` are classified by their reason text. Every state change broadcasts
`jobsChanged` for the job's game. The job states themselves are specified in
[generation-queue.md](./generation-queue.md).

### A worker short of memory

- The session remembers each model its worker refused with `insufficient_memory`: since when, and when last
  (`memoryShortages`, kept in its attachment).
- The worker is offered no job of that model for a tenth of the time it has been short, one minute at most
  (`WAIT_SHARE`, `MOST_WAIT_MS`). So a job starts late by at most a tenth of its wait, and at first by nothing.
- Meanwhile it is offered jobs of other models, however many of the short one stand before them.
- Once it may be asked again, jobs of other models still come first (`AskingOrder`). Of several models it is short of,
  the one refused longest ago is asked first. So a job it has room for never waits behind one it has not.
- The shortage ends when the worker accepts a job of the model, reconnects, or refuses none for two minutes.
- Each dispatch log names it ("short of memory for <model>"), and each refusal is traced with how long it has lasted.
- A job another worker failed is still left to it: memory comes free, as a busy worker does.
- Evidence: on 24 December 2026 four waiting jobs were offered on every heartbeat of two machines, 17,285 times, and
  refused for memory 17,257 times. Replayed under this rule, the 45,652 such refusals of 13 to 26 December come to
  4,539. Of the 15 jobs that found room again, 9 start as soon as before and the latest 55 s later.

### A job's place in line

- `queuedAt` says since when a job waits for its turn. The job that waited longest is next, but for a machine that
  [stays with its model](#a-machine-stays-with-its-model).
- A job keeps its place when a machine turns it down (any `reject` that counts no attempt), when its machine is deleted
  and when a studio restart lost [its claim](#stale-claims): none of these is the job's fault.
- A job goes last when it is queued, when an attempt of it failed, when somebody retries it, and when its offer went
  unanswered. A job that no machine can read would otherwise stand before all others for good.
- While one machine weighs a job, another that comes free takes the next one. The job then slips one turn, never to the
  back.
- A row without `queuedAt` was queued before the studio kept it, and goes first.
- Brainstorming counts its "Waiting for a worker" from the same time.
- Evidence: a refusal once put a job last, for every machine. On the evening of 28 December 2026 machines without room
  turned 105 of 154 jobs down, 1,166 times in all. Later jobs overtook 53, one was turned down 54 times, and the longest
  wait was 594 s. Replayed in line, the longest wait is 445 s and 12 jobs instead of 17 wait over five minutes.

### A machine stays with its model

- A machine that made a job is offered the jobs of the same model first, the one that waited longest before the others.
  Another model has to be loaded, and often the one before it stopped.
- It stays for 5 minutes at most (`MOST_STAY_MS`, safe range 3 to 10 minutes), counted from the offer of the first job
  it made of that model in a row. After that the job that waited longest is next, whatever its model. So a job is
  overtaken for 5 minutes and one job at most.
- The session keeps it (`modelStay`, in its attachment). A reconnect forgets it, and the line goes by age.
- A job that fails, that the machine cannot run, or whose offer goes unanswered ends the stay. Such a job goes last in
  line, and the stay would bring it straight back.
- A model the machine is [short of memory](#a-worker-short-of-memory) for still comes after all others.
- A new job that finds several free machines goes by turns, as before.
- Evidence: on the evening of 28 December 2026 songs and their covers waited in one line. UT180461 made a song of 150 s
  in 53 s after another song and in 127 s after a picture, and a picture in 84 s after a picture and 123 s after a
  song. It changed models 53 times in three hours. The evening replayed for both machines, by age and with the stay:

  |                       | By age  | With the stay |
  | --------------------- | ------- | ------------- |
  | Changes of model      | 92      | 58            |
  | Average wait          | 90 s    | 52 s          |
  | Longest wait          | 426 s   | 288 s         |
  | GPU time for 154 jobs | 264 min | 235 min       |

- Evidence for 5 minutes: with four songs always waiting for one machine and a person who asks for a picture now and then,
  95 of 100 pictures start within 452 s by age, 276 s with a stay of 5 minutes and 523 s with one of 10.

### A worker whose GPU is held

- On a machine that runs Spinner, agents and the worker take turns on the GPU
  ([the gpu slot](https://github.com/webbertakken/studio-worker/blob/main/docs/runtime/gpu-slot.md)). While other work
  holds it, the worker turns every offer down as `busy`.
- It says so beforehand: `gpuHeldByOthers: true` in the `capabilities` of its `hello` and heartbeats. It is offered
  nothing meanwhile, by a heartbeat or as a job is created.
- The first heartbeat without it brings an offer, so a job starts as soon as when it was offered on every heartbeat.
- Its own job is no other work: the worker says `false` then, and is offered the next job the moment that one ends.
- It is never stored: a session knows it, the worker's row does not. An older worker that does not say is asked as before.
- The dispatch log names it ("its GPU is held by other work").
- A job another worker failed is still left to it, as to a busy worker.
- Evidence: on 28 December 2026 PCWebber was offered 608 jobs in 95 minutes and turned 575 down for its held GPU. Each
  cost a claim, a requeue and two stored log lines.

### A job that takes its machine down

A job can end the program that makes it: one that reserves more memory than there is takes the whole worker down, with
every other job it runs. Handed on, it would do the same to the next machine, for each of its
[twelve tries](./generation-queue.md#trying-again).

- A job's `losses` (migration 0034) count the machines that went away without a word while they made it: the socket
  closed without a goodbye (`wasClean` is false), or the heartbeat stopped. A worker that is stopped, or whose computer
  shuts down, says goodbye and is no loss.
- The first loss is an attempt like any other, for a computer may be switched off or lose its network.
- The second ends the job (`MOST_LOSSES`), whichever machine it was: `failed`, in words that say so and that Retry starts
  it anew.
- A worker that is [back with the job](#a-job-in-flight-across-a-reconnect) goes on with it and the loss is taken off, so
  deploys and a network that blinks never add up.
- A job queued anew has no losses.

### A claim that is over

A picture, a sound or a song arrives over HTTP, so for a moment the worker's session still holds a job whose result is
stored. Whatever gives the job up in that moment changes nothing: the socket closes, the worker says that it is idle, or
that the job failed because the answer to its upload got lost.

- A worker gives up only a job that is `claimed` and claimed by it (`claimOn`, `candidateSelection.ts`).
- A finished job stays finished, and one that another worker makes by now stays with that worker.
- Neither counts an attempt or a loss. The log says so ("a claim given up was over already").

### A job in flight across a reconnect

A socket can drop while its worker runs a job: a deploy restarts the Durable Object, a network blinks.
The run goes on, and the worker is back a second later. The worker says which job it holds, and the
studio gives the claim back instead of offering that job, or another.

- `hello` carries `currentJobId`, optional: the job the worker still runs, or whose outcome it has
  not had acknowledged. Absent or `null`: none.
- The studio gives the claim back (`giveClaimBack`, `candidateSelection.ts`) in three cases:
  - the row is still claimed by this worker (a restart dropped the socket without a close). Nothing
    is written;
  - the row is `queued`, unclaimed, last claimed by this worker (`lastWorkerId`), with a counted
    attempt: the drop released it and nobody took it since. It is claimed again and the attempt and
    the loss the release counted are taken off, since the same run goes on. Its stage is kept;
  - the row is `failed` because this drop was its [second loss](#a-job-that-takes-its-machine-down),
    and nobody resolved it since. It is claimed again in the same way.
- Any other row is not given back: another worker claimed it, it is done or failed for another
  reason, its operator cancelled it, or it was queued anew (retry and enqueue set the attempts to 0).
- `welcome` answers with `currentJobId`: the job the studio counts as this worker's, or `null`. The
  session's slot holds that job, so its `progress`, `completeJson` and `fail` are taken as before
  the drop, and so is its `/complete`.
- A `hello` that names a job is offered nothing, given back or not: the worker is busy. Its next
  idle heartbeat offers it work.
- A `hello` waits for the end of the worker's previous session when that is still being written, so
  a release never lands on top of the claim it gave back.
- A worker sends job frames on a new session only when `welcome` names the job. A studio that names
  none (older, or the claim is gone) closes the socket on a frame for a job it does not count.
- Each claim given back or refused is traced (`workerConnections`, "claim given back",
  "claim not given back").
- A job another worker took between the drop and the `hello` stays with that worker: the first run's
  result is refused (409).

### Stale claims

A claim lives in two places: the job row in D1 (`claimed` or `running`, `claimedBy`) and the
worker's session in the Durable Object. A studio restart (every deploy) drops every socket without a
close reaching the session, so the "socket closes" release never runs and the row stays claimed
forever: nothing else ever looks at it again.

- The worker is the one who knows. A heartbeat in which the worker reports no
  job (`currentJobId: null`) while the session holds no offer settles every claim D1 still pins on
  that worker (`settleStaleClaimsHeldBy`, `candidateSelection.ts`), then offers the next job as
  usual.
- A claim younger than a minute (`STALE_CLAIM_GRACE_MS`) is left alone: its offer may still be on
  its way. A later heartbeat settles it.
- A claim at most a day old (`STALE_CLAIM_REQUEUE_MAX_AGE_MS`) goes back to `queued` with no attempt
  counted: losing its worker is not the job's fault. An older one, or one with no claim time, fails
  with the reason: a day-old job has nobody waiting on it, and reviving months-old jobs would spend
  the GPU on them.
- It runs on the idle heartbeats of a session's first minute and once more after it: every claim of an
  older session is past the grace by then (`claimsSettled`, kept through hibernation). It finds the
  claims by status among the jobs claimed now, so its cost does not grow with what the worker has
  made. A failed settle is logged (`transient`) and tried again on the next idle heartbeat. Each
  settle that changes a job is traced (`workerConnections`, "stale claims settled") with the jobs it
  re-queued and failed.
- A worker that never comes back keeps its claims until it reconnects, or the operator deletes it.

## Machine id

A reinstall of the worker makes a new install, a new registration and a new worker id; the machine
id is what stays the same, so the studio can tell the operator it is the same computer and keep its
contribution together.

- The worker derives it from the operating system's own machine identifier (`/etc/machine-id` on
  Linux, `IOPlatformUUID` on macOS, `MachineGuid` on Windows), hashed with SHA-256 under a
  studio-worker prefix, and sends the first 32 hex characters. The raw identifier never leaves the
  machine, and the hash is useless to any other application.
- It stays the same across reinstalls, updates and registration resets of the worker; reinstalling
  the operating system changes it.
- The studio accepts exactly 32 lowercase hex characters. Anything else (missing, malformed, an
  older worker) is stored as unknown (`NULL`) and never fails the frame or the request.
- It is a claim the worker makes, not a credential: it never grants access, never approves a
  registration, and two workers that claim the same machine id only share a contribution figure.
  (default)
- `GET /workers` lists each worker's `machineId`; each pending request lists `sameMachineAs`: the
  registered workers (id and machine name) with its machine id, so a reinstall reads as such in the
  Pending Workers panel ("Same machine as PCWebber").

## Contribution

The studio keeps a ledger of the jobs each worker completed, so whoever hosts a worker can see what
it gave the studio, and a reinstall keeps its history.

- `studioWorkerContributions` holds one row per worker, job kind and UTC day: `workerId`,
  `machineId` (the worker's at the time, or `NULL`), `kind`, `day` (`YYYY-MM-DD`), `jobs`.
- A job counts once, when it becomes `done` (the multipart `/complete` and `completeJson`). The
  ledger write sits in the same D1 batch as the job's update and counts only a job that was not
  `done` yet, so a repeated completion never counts twice. Every kind counts, warm-ups and live
  checks included. (default)
- The ledger is never pruned: deleting a job, or a worker, leaves its contribution.
- Migration 0084 fills it from the done jobs the studio still held, by `lastWorkerId` and the day of
  `completedAt`. Jobs deleted before then are not in it.
- On `hello` with a machine id, the studio tags that worker's untagged ledger rows with it. A worker's
  contribution is the sum over the rows of its worker id, and of every row tagged with its machine
  id: per kind, plus `since`, the earliest day, and `days`, the last 371 days one by one (the 53
  weeks a worker's Home page shows).
- `welcome` carries it as `contribution: { total: { <kind>: <jobs> }, since: <day> | null, days:
  { <day>: { <kind>: <jobs> } } }`; a day without jobs is not listed. When
  the read fails, `welcome` leaves it out and the studio logs `degraded` (`workerConnections`,
  "contribution unavailable"); the hello carries on.
- "Today" is the worker's to count, on its own clock; the studio's days are UTC and only order the
  ledger. (default)

## Warm models

An image model's registry entry may set `keepWarmSeconds` in its CLI defaults
([models and profiles](./models-and-profiles.md#concepts)); the studio passes it to the worker in
the offer's `modelSource.cliDefaults`, as it is.

- It asks a worker to keep the model loaded for that many seconds after a job, so the next picture
  of the same model skips loading it (the studio worker keeps an `sd-server` child warm).
- A warm model holds its memory on the worker, which the worker's own memory admission counts; a
  job for another model evicts it first. The dispatch does not know what is warm: a machine
  [stays with its model](#a-machine-stays-with-its-model) for a few minutes whether or not it asks to be kept warm.
- A worker that does not know the setting ignores it and loads the model per job, as before:
  slower, but correct.
- Absent or 0 means no warm model.

## Liveness

- Workers heartbeat about every five seconds; each heartbeat updates the session in memory and
  returns `heartbeatAck`. Liveness lives in the Durable Object, never in D1.
- A session's status comes from its in-memory `lastHeartbeatAt` (`workerLiveStatus` in
  `WorkerConnections/liveness.ts`): `offline` after 30 s without a heartbeat (`STALE_AFTER_MS`),
  `idle` after 10 s with no current job (`IDLE_AFTER_MS`), otherwise `online`. A worker without a
  session is `offline`.
- The worker row is the registry and the history, not the heartbeat log. The Durable Object writes
  it (`persistHeartbeat`) only:
  - on `hello` (the worker comes online);
  - on a heartbeat whose capabilities or reported `currentJobId` differ from the last write;
  - when the session's status changes (`online` and `idle`, checked on each heartbeat and alarm);
  - when the session ends (close or sweep), with `lastHeartbeatAt` set to its last heartbeat;
  - otherwise at most once per `HEARTBEAT_PERSIST_INTERVAL_MS` (10 minutes) per worker, so
    `lastHeartbeatAt` keeps a coarse history. Job claims and releases still write `currentJobId`
    when they happen. A connected worker therefore writes its row a few hundred times a day at most,
    not every five seconds.
- The session remembers its last write (`persisted`: when, what, which status) in its WebSocket
  attachment, so a Durable Object woken from hibernation does not write again; a session without one
  writes on its next heartbeat.
- The Durable Object's alarm is a sweep deadline, not a tick: it is due when the most silent
  session's last heartbeat turns 30 s old (`STALE_HEARTBEAT_MS_DEFAULT`), and there is none while no
  session is connected. When it fires it closes every session silent for more than 30 s,
  broadcasting `workersChanged`; the close releases any held job. It then sets the next deadline.
- Heartbeats move the deadline forward, but only once it has fallen more than half the stale window
  (`SWEEP_REARM_MS`, 15 s) behind where it should be, so the alarm is written about every 15 s and
  never fires while workers heartbeat. The deadline is never later than the true one, so a session
  that falls silent is swept 30 s after its last heartbeat, after at most one early firing that
  finds it not yet stale and sets the exact deadline. Every firing is a billed Durable Object request; the earlier 10 s tick billed
  8,640 a day with a healthy worker connected.
- `GET /workers` (the Workers view) reads the worker rows from D1 and the live sessions from the
  Durable Object (`GET /live-workers`, `readLiveWorkers` in `doClient.ts`). A worker with a session
  shows its live capabilities, `lastHeartbeatAt`, freshness, server-tracked `currentJobId` and its
  `workerLiveStatus`; one without shows its row as last written and `offline`. Either is `disabled`
  when `autoEnabled` is off. When the Durable Object cannot answer, the route answers `503`
  `{ error: 'worker liveness unavailable' }` and logs `degraded` on the `workers` scope; it never
  guesses a status from the row.
- `DELETE /workers/:id` removes the row and calls `notifyWorkerDeleted`, which closes the live
  socket with `4004` and drops the session so no further offers reach it. It then releases every job
  the worker had claimed (`releaseClaimsHeldBy`: back to `queued`, no attempt counted) and calls
  `notifyJobCreated` for each, so the remaining workers pick them up. The response lists them as
  `releasedJobIds`.
- Only the owner in person may call it; an agent never acts with the owner's role and gets `403 owner_only`.
- It is audited (`workerRemoved`, target `worker:<id>`, detail `{ machineName, releasedJobs }`).
- The Machines page offers it on an offline machine that holds no job (Webber, 23 December 2026).
- A removed worker that connects again is answered `404 worker not found`; it then asks to join by itself (its version
  0.4.18 or newer), so nothing is installed anew.

## Worker logs

A `logBatch` frame carries up to 200 entries (`ingestLogs`, `workerLogStore.ts`). They are written
to the D1 `workerLogs` table in chunks of 50 and mirrored into the in-memory log buffer the
dashboard's log viewer reads. A message is kept up to 4,000 characters.

The table is indexed by machine and by job, each with the time. A query names one of the two, or goes machine by machine
as `yarn workspace @studio/app worker-logs` does; one by time alone reads the whole table and holds up the queue.

## Lending

A machine can lend its processor to another machine of the pool, which then runs work of its own there.
The studio is only the way between them: neither has to be on the other's network, nor open a port.
What is lent, to whom and for what is the business of the two programs. The first is Spinner, whose long test runs go to
such a machine ([studio-worker, Lend to Spinner](https://github.com/webbertakken/studio-worker/blob/main/docs/runtime/lend-to-spinner.md)).

- **The studio's owner allows it**, no agent and no machine: on the machine's card, **May lend to**, or by
  `PUT /workers/:id/lending` with `{ "mayLendTo": worker | null }` (`studioWorkers.mayLendTo`, migration 0041).
  It names one other machine, and no machine may lend before that. It decides no job of the studio.
- **A pass opens the road and nothing else.** It is the hexadecimal HMAC-SHA256 of `studio-worker lending pass v1` under
  the hexadecimal SHA-256 of the worker's token. So the worker makes it of its token, the studio of the hash it keeps,
  and it ends with that token. Whoever holds only a pass can do nothing as that worker.
- The machine that is lent to opens `GET /workers/:id/lending/main` and waits there, one connection for as long as it wants
  lenders. For each connection of a lender (`GET /workers/:id/lending/lend`) the studio tells it
  `{ open, lender }`, and it opens `GET /workers/:id/lending/main/<connection>`. All are WebSockets with the pass as Bearer.
- **The studio joins two connections and reads neither.** It says `{ "joined": true }` to both, and from then on passes each
  message on as it is. What goes along is TLS between the two machines, with a certificate that the studio does not have.
  It sees who calls, when, and how many bytes.
- **It holds nothing.** A lender that speaks before it is joined is ended (`nobody-there`). How much may be on its way is
  counted by the two ends, at most 4 MB each way.
- When one end closes, the other hears `{ "ended": why }` and is closed. The word comes first, for a client hears of a
  close only once its TCP connection ends.
- One machine waits at a time: a second connection takes the place of the first (`replaced`).
  A lender has at most 16 connections (default).
- A machine that may lend no more, or that is removed, has every connection ended at once (`not-allowed`).
- `LendingRoad` is a Durable Object of its own for each machine that is lent to, so its bytes pass by no worker's session.
  It sleeps between two messages, and no timer runs in it: Cloudflare counts its messages and the moments it is awake.

| Refusal              | Status | When                                                    |
| -------------------- | ------ | ------------------------------------------------------- |
| `not-allowed`        | 403    | the owner has not let this machine lend                 |
| `nobody-lends`       | 403    | no machine may lend to this one                         |
| `main-away`          | 503    | the machine that is lent to does not wait at the moment |
| `too-many`           | 429    | the lender has 16 connections                           |
| `no-such-connection` | 404    | the lender is gone, or its connection was taken already |

### Lent runs

Jobs shows how busy each machine is, so a machine tells the studio what it runs for another one.
Webber asked for it on 2027-01-01. The studio still reads nothing of what goes along the road: the lending machine tells it.

- The frame is `{ "type": "lentRuns", "runs": [{ "id", "lentTo", "name", "repository", "startedAt", "endedAt"?, "exitCode"?,
  "why"? }] }`, at most 64 runs. `lentTo` is what the other machine is called. Texts are clipped at 300 characters.
- **It tells all that runs now**, and what ended since it last told. So a run that it names no more has failed, as its
  machine stopped. It tells at every change, as it connects, and each minute while something runs.
- A run that says nothing for 3 minutes reads as failed, "The machine went silent", until its machine speaks again.
- A run that came to its end is done, whatever its exit code; Jobs names a code that is not 0. One that broke off has failed.
- **It is no job of the queue.** It stands in a table of its own (`lentRun`, migration 0055), counts in no contribution, and
  nobody can cancel, resolve or run it again here. `GET /jobs/all` and `/jobs/counts` hold it only with `lent=include`, under
  the project `_lent`, so no agent that mends failures meets one.
- **Only the studio's owner in person reads its name, its repository and why it broke off.** Everybody else, the owner's agents
  included, sees a lent run: its machine, whom it is lent to, its state and its times.
- Its times are the machine's own, never later than the studio's. It is kept for 30 days (default).

## Relocation

The studio can move to another host; workers follow by themselves, once they run a version that can.

- Every `welcome` carries `STUDIO_ORIGIN` (`https://studio.takken.io`) as `canonicalUrl`; unset, nothing is announced.
- An updated studio-worker probes `<canonicalUrl>/graphics/api/workers/<id>/probe` with its own token and moves only
  on a `200` naming itself; it returns to this studio if the new one never welcomes it (the worker's
  `~/Repositories/studio-worker/docs/runtime/relocation.md`).

## Where it lives

- Durable Object: `apps/studio/src/modules/generation/server/WorkerConnections/`
  (`WorkerConnections.ts` runtime shell, `orchestrator.ts` logic, `jobDispatch.ts` offers and claims,
  `workerTransport.ts`, `candidateSelection.ts`, `repository.ts`, `sessionStore.ts`,
  `parseInbound.ts`, `doClient.ts`).
- Routes: `routes/workers.ts` (registration, connect, admin), `routes/queueWorkerRoutes.ts` (`/complete`).
- The Durable Object also serves the dashboard's realtime channel (`/connect-client`).

## Decisions

- **Pull-based local workers.** Contributors run a binary that dials out, so no inbound port, tunnel
  or proxy is exposed on a home network, and any PC with a GPU can join.
- **One server-driven WebSocket per worker.** The Durable Object offers work as soon as it is queued
  instead of workers polling, cutting pickup latency from seconds to milliseconds and idle traffic
  to heartbeats. It reuses the hibernatable-socket pattern of the room Durable Object, so it adds no
  new operational surface.
- **A single global Durable Object.** One object sees every worker and every transition, so
  matching, fan-out and the dashboard's realtime channel need no coordination.
- **D1 compare-and-set decides ownership.** The claim is one conditional update, so two offers can
  never own one job, and an in-memory reservation stops one worker receiving two.
- **The server owns job identity.** The session remembers the offered job's `gameId` and attempts,
  so a worker cannot redirect a completion or reset its own attempt count.
- **Busy is not failure.** A worker declining because it is busy or paused requeues the job without
  spending an attempt, so bulk queues are not failed by one slow worker.
- **No synthetic fallback.** A job lacking a model source fails loudly; the synthetic engine runs
  only when an operator registers a synthetic model and chooses it.
- **Turns over seniority.** The earliest connection used to win every tie, so with one queued job at
  a time the same worker took a whole batch while the others sat idle (11 Oct: 30 images on one
  worker). Taking turns by the latest offer spreads the work without changing which workers are
  eligible.
- **Selection by capability, not model name.** Workers declare task kinds and VRAM; the studio ships
  the model to them, so adding a model never requires updating workers.
