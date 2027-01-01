# Public API

Everything the UI does goes through the public API, so agents and connected apps can do it too.

## Shape

- Base path `/api/v1`; JSON in and out; files as multipart in and as streams out.
- Callers: a member's session (cookie), an agent token, an app token (Bearer); one middleware resolves all three.
- Every route names its scope; a token without it is refused `403` with `{ error, code: "scope_missing", scope }`.
- A route that names none is closed to app tokens ([What an app reaches](#what-an-app-reaches)).
- Errors are `{ error, code }` with a stable `code`; a transient infrastructure failure is `503` with `Retry-After`.
- Lists page by cursor (`?cursor=`, `limit` up to 100) and answer `{ items, nextCursor }`.
- A breaking change makes `/api/v2`; `/api/v1` keeps working until no caller used it for 30 days.

## Resources

| Resource     | Routes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Scope                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Runs         | `POST /runs` (role, mode, inputs), `GET /runs/:id`, `GET /runs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `jobs:run`, `jobs:read`                             |
| Jobs         | `GET /jobs`, `GET /jobs/:id`, `POST /jobs/:id/cancel`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `jobs:read`, `jobs:run`                             |
| Assets       | `GET /assets`, `GET /assets/:id`, `GET /assets/:id/versions/:n`, `POST /assets`                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `assets:read`, `assets:write`                       |
| Library      | `GET /library/items?kind=&maker=&words=&cursor=&limit=`, `GET /library/bursts` (the same query), `GET /library/items/:id`, `GET /library/items/:id/file`, `GET /library/items/:id/face`                                                                                                                                                                                                                                                                                                                                          | `assets:read`                                       |
| Review       | `POST /review/items` (asset, title, model), `GET /review/items?asset=`, `GET /review/queues`, `GET /review/queues/:id/next?skip=`, `POST /review/verdicts`, `DELETE /review/verdicts/:id`                                                                                                                                                                                                                                                                                                                                        | `review:read`, `review:write`                       |
| Audition     | `GET /audition/games`, `POST` (answers its key once), `GET /audition/games/:id`, `POST …/key`, `GET …/files/:file`, `POST …/takes`, `PUT …/sounds/:moment`, `GET …/people`, `PUT` and `DELETE …/people/:memberId`; [audition.md](../010-audition/audition.md)                                                                                                                                                                                                                                                                    |
| Audition key | A game's own key, not a session: `POST /audition/push/look`, `PUT /audition/push/files/:file`, `POST /audition/push`, `GET /audition/pull`, `GET /audition/pull/files/:file`                                                                                                                                                                                                                                                                                                                                                     |
| Reports      | `POST /reports` (201 with its id), `GET /reports`, `GET /reports/news`, `POST /reports/read`, `POST /reports/:number/stars`, `GET /reports/:number/picture`, `GET …/answers/:nth/picture`; [reports.md](../012-reports/reports.md)                                                                                                                                                                                                                                                                                               | a member or their agent, of their own alone; no app |
| Content sets | `GET /content-sets`, `POST /content-sets`, `POST /content-sets/:id/moves`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `content:read`, `content:write`                     |
| Models       | `GET /models`, `GET /roles`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `models:read`                                       |
| Workers      | `GET /workers`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `workers:read`                                      |
| Destinations | `POST /apps/:id/destinations/:destinationId/deliveries`, `GET /deliveries?asset=`, `POST /deliveries/:id/send-again`                                                                                                                                                                                                                                                                                                                                                                                                             | `assets:deliver`, `assets:read`                     |
| Me           | `GET /me`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | any caller                                          |
| Members      | `GET /members`, `PATCH /members/:id` (role), `DELETE /members/:id`                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `team:read`, `team:write`                           |
| Invites      | `GET /invites`, `POST /invites` (email, role), `DELETE /invites/:id`                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `team:read`, `team:write`                           |
| Invite link  | `GET /invites/by-token/:token`: the invited e-mail, its inviter and whether it is open                                                                                                                                                                                                                                                                                                                                                                                                                                           | none                                                |
| Apps         | `GET /apps` (the approved apps offered to the caller, each `installed`; the owner sees all), `POST /apps/:id/install` and `DELETE` (a member's session only), `PUT /apps/:id/members/:memberId` and `DELETE` (the owner offers it), `POST /apps` (origin), `POST /apps/:id/approve`, `POST /apps/:id/reread`, `POST /apps/:id/secret`, `POST /apps/:id/token` (a member's session only: the handoff), `POST /apps/:id/server-token` (the app's backend, signed with its secret), `PATCH /apps/:id` (enabled), `DELETE /apps/:id` | any caller; `team:write` to change                  |

- `POST /words/tasks/:id/answer` is Runa's alone: `{ answer }` or `{ refused }`, with the key of that one task as its Bearer
  ([brainstorming](../008-brainstorm/brainstorming.md#words)). `401` for another key, `404` for no such task, `409` when
  it was answered before, `410` when nobody waits any more.
- `team:write` is the owner's alone: a member's session lacks it, and no agent or app token is ever given it.
- Without a session, a route that needs one answers `401` with `{ error, code: "signed_out" }`.

- A run is the one way to run a model (the minis "run a role" service): the studio picks the route, local or hosted.
- A run's price is known before it runs: `GET /generation/model-roles/projects/:project` answers each role's
  override, resolved model and `plan`, `{ ok: true, modelId, route, provider, estimateUsd }` or `{ ok: false, message }`.
- `GET /generation/models/:id/parameters` answers a model's parameters, each with its `original`, `override` and
  `current` default; `PUT /generation/models/:id/parameters/:key` `{ value, reason? }` sets the team's override
  (`value: null` clears it), any member or their agent, audited (models-and-profiles.md, "Parameters").
- `GET /generation/model-roles` answers the global defaults, each with its `records` entry (`modelId`, `since`, `by`), and
  every project's override; only the owner sets a default, a member a project's override.
- `POST /generation/runs` is multipart: `run` (JSON: role, project, runId?, modelId?, prompt?, size?, instruction?, box?,
  seed?, deliverTo?, parameters?) and the `picture` and `mask` files (8 MiB each at most); it answers
  `201 { run: { runId, route, status, asset, model, estimateUsd } }`, or `409 { error, reason }` when no route can
  run it. `GET /generation/runs/:id?route=` reads it.
- A run's `parameters` (by key) are checked against the local registry model its route runs and carried as its task's
  `options`; a key the model lacks or a value outside its range is refused with `409`, and a hosted route takes none.
  The Playground's `/images/generate`, `/images/:id/iterate` and `/images/:id/edit` take them the same way.

- `GET /library/items` answers `{ items, next }`: the team's finished assets, newest first, 60 a page (at most 200);
  `next` is the cursor of the following page, null on the last. `kind` is `picture`, `drawing`, `model`, `song` or
  `sound`; `words` matches title, prompt, project, model and maker. An item's `id` is `<source>.<record id>`.
- `maker` is a member's id, or `me`. `GET /library/bursts` answers `{ bursts, next }`: each burst its `lead` (the newest
  item), its `members` (`{ id, face, wantsPoster }`, newest first) and `until` (when its oldest was made). A burst cut
  by the end of a page goes on in the next one.
- An item's `width` and `height` give its face's proportions: a picture's own size, else that of the picture kept of
  it; null when its record keeps neither.
- An item answers its `maker` (`{ id, name }`, null for an app's or an agent's run), `asset` (the name Review and
  deliveries take), and where its `file` and `face` (the picture that shows it, or null) are served.
- `/file` and `/face` need a caller; both answer one byte range and name the file after the asset
  (`Content-Disposition`). A 3D model's `face` is the picture kept of it; until one is (`wantsPoster`), it is the
  picture its maker put in, null for anyone but that member and their agents. A picture's `face` is its small version;
  until one is kept (`wantsPoster`), it is the picture itself. `/file` is always the picture itself.
- `PUT /library/items/:id/poster` (`assets:write`; the body a PNG, JPEG or WebP of at most 1 MiB and 1024 px) keeps the
  picture of a 3D model, or the small version of a picture, and answers the item; the first one stays, a later one is
  `409`, until a job makes the asset again under its name.
- `POST /music/jobs/:id/cover` draws a picture for a song that has none (`202 { job }`); a song that has one, or whose
  picture is being drawn, is `409`.
- Files are answered as every asset is ([Asset files](#asset-files)), a drawing as `image/svg+xml`.

## What an app reaches

- A connected app acts for a member with the scopes the owner approved, and reads and changes only what the member
  shares with the team. What is the member's alone is no app's, whatever its scopes, its server token included.
- The member's alone are every brainstorm, their Playground (what they put in, and their runs with their failures), their
  favourites, and their agents' access.
- One rule says it for every module (`studioModule`): a module names the groups an app reaches and the scopes they
  take (`appRoutes`). Every other group is closed, and so is a module that says nothing.
- A closed route answers an app `403` with `code: "members_only"`, the same whether or not the thing it names exists.
- Open to apps are generation, music, sound, the Library and the hosted providers' spend, without the favourites.
- The queue and the Library are the team's: an app reads there what every member reads, the jobs and the finished assets
  of the Playground among them. The picture a member put in for a 3D model stays theirs.

## Projects

- A project is the id every job, asset and model-role override is filed under (`adhoc` when a job names none).
- Requests name it as `project` (query) or `projectId` / `project` (body); one short slug, `[a-zA-Z0-9_-]`.
- Stored rows and the worker wire keep the field `gameId` (or `game` for music and sound jobs): released studio-workers
  read it in every offer, and production rows copy across unchanged. Answers carry the stored names.
- An asset key starts with its project: `<project>/<kind>/<name>/latest.<ext>`.

## Asset files

- The studio decides what an asset is, from its extension and its first bytes; the type its sender names counts for
  nothing.
- It keeps pictures (`webp`, `png`, `jpg`, `jpeg`, `gif`), sounds (`wav`, `mp3`, `ogg`), films (`mp4`, `webm`), 3D models
  (`glb`), converted models (`onnx`) and, under the kind `svg` only, passive drawings (`svg`). Anything else is
  refused `415` with the reason.
- An `onnx` or `svg` file is kept as opaque bytes (`application/octet-stream`).
- The parts of an asset key hold one shape, on an upload, a worker's result, a queued job and a rollback, else `400`:
  project `[a-zA-Z0-9_-]{1,64}`, kind `[a-z][a-z0-9_]{0,31}`, name `[a-zA-Z0-9._-]{1,128}` (never `.` or `..`),
  extension `[a-zA-Z0-9]{1,16}`.
- One function (`serveObject`) answers every stored file, on the public download and on the signed-in routes. A type the
  studio does not keep is answered as opaque bytes; every answer says `X-Content-Type-Options: nosniff`; every file but a
  sound or a film carries `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`.
- What is stored is private until this page names it open. Open is a finished asset's file and nothing else:
  `<project>/<kind>/<name>/latest.<ext>` or `v<number>.<ext>`, of a project that is neither
  [private](#private-projects) nor [the owner's](#the-owners-projects). A run's inputs, an asset's `_meta.json` (it
  names who made each version), a kept poster and every kind of file added later are read through a signed-in route
  that says who may.

## Asset reads

- The download of an open file (`GET /api/v1/generation/assets/<key>`, and the same under `/music` and `/sfx`) needs no
  credential: its key is the capability. One rule (`OpenAsset`) judges the very key that is read; any other address,
  however it is written, is `404`, the same whether something lies there or not.
- An open file's address never leads to a private one.
- A job files its result under its id, a random UUID unless the caller names the job; an upload under the name
  its uploader gives. Nothing secret goes under a name a caller chose.
- Released studio-workers fetch job inputs (init, mask and reference pictures) by URL without a credential: a run's own
  through its [run-input address](../009-generation/generation-queue.md#run-inputs), a finished asset by its key;
  member-only downloads would break every released worker, so downloads stay capability reads.
- A download answers one byte range (`Range: bytes=a-b`, `a-`, `-n`) with `206` and its `Content-Range`, so a
  player seeks in a song without fetching it from the start; a range past the end is `416`, several ranges or a
  malformed header get the whole file. Every download says `Accept-Ranges: bytes`.
- Listings, versions, metadata and uploads need a member, an agent or an app token.
- Connected apps get approved assets pushed to their destination; they never read the studio's downloads.
- A worker release that sends its token on downloads from its own studio lets downloads become worker-or-member
  reads; until every worker runs it, capability reads stay.

## Private projects

- `brainstorm` (Brainstorming's pictures), `_bench` (the benchmark's), `audition` (sounds made for a game) and `_games`
  (what the games' agents show of their work) are private: a job there, its words and its files are its maker's alone. The maker is the member who queued it, their
  agents included, or the connected app whose token did; an app never reads a member's.
- To everybody else, the owner included, its id answers as one that does not exist: reading, replacing, retrying,
  cancelling and resolving the job, reading its run, and uploading, listing or rolling back its file.
- A run is private wherever it ran: a call to a hosted provider keeps its maker as a job does.
- The queue shows others such a job while a machine is or is about to be busy with it, as a private run
  (`isPrivate`): its project, kind, model, machine, state and times, without its words, error, file or id.
  `GET /workers` names it `private`. [The board](../009-generation/generation-queue.md#the-board) says so for an hour after.
- Its files are never open, sent to review or delivered by hand, and its runs never stand in the Library. Its maker
  reads a file by its job, `GET /jobs/:id/file`.
- A job there without a known maker is nobody's to read.

## The owner's projects

- A project whose name ends in `-audition` is the studio's owner's, whoever queued its jobs: the owner in person reads
  its jobs, their words and its files, and nobody else does, the owner's own agents included.
- To everybody else its sounds and songs stand in no list and in no search of the Library, and an id of one answers as
  one that does not exist. The queue shows its busy jobs as private runs.
- Its files have no open address. The owner hears them in the Library.
- Making something there is refused to everybody else with `403 owner_only`.
- One rule says which projects these are (`OwnersProjects`), by the ending of the name alone.

## SDK

- `@studio/sdk`: typed client for every route, generated from the route schemas; used by the CLI and the minis app.
- The SDK validates answers with the same schemas, so a changed API fails loudly in the caller's tests.
