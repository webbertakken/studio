# System architecture

## Shape

- One Cloudflare Worker (Hono) serves the API under `/api/v1` and the single-page app (Vite, React) as static assets.
- The libraries the app is built on are files of their own (`vite.config.ts`): after a deploy a browser fetches the
  app's part alone, and three.js comes with the first 3D model.
- D1 (`STUDIO_DB`) holds every record; R2 (`STUDIO_ASSETS`) holds every file; nothing is kept on a worker.
- A Durable Object (`WorkerConnections`) holds the studio workers' WebSockets and the browsers' realtime sockets.
- Another (`LendingRoad`), one for each machine that others lend their processor to, joins the connections of the two
  ([worker-pool.md](../009-generation/worker-pool.md#lending)).
- Studio workers are the `studio-worker` Rust app on the team's machines; they pull work over the WebSocket.
- Hosted providers (BFL, Replicate, apiframe, ElevenLabs) are called by the Worker through one gateway.
- Connected apps are separate deployments; they embed in the shell and call the public API with a handed-off token.

### What a browser keeps

- A browser keeps every file of the app for a year and never asks for it again, as a file's name changes with its
  content. It asks for the page itself on each visit.
- The build names each file it made (`keptFilesPlugin.ts`), never `/assets/*`. Cloudflare answers a file that is not
  there with the page, and a browser that kept the page under a script's name could not open the studio again.

## Modules

| Module     | Owns                                                                 |
| ---------- | -------------------------------------------------------------------- |
| `make`     | Playground modes: image, edit, SVG, 3D; music and sound              |
| `library`  | Assets, versions, favourites, search, downloads                      |
| `review`   | Review queues, verdicts, undo, audit                                 |
| `content`  | Content sets, lifecycle, provenance, credit lines                    |
| `jobs`     | The generation queue, states, reasons, the activity feed             |
| `workers`  | Joining, sharing, dispatch, liveness, contribution                   |
| `models`   | Registry, roles, benchmark, conversion                               |
| `hosted`   | Provider gateway, costing, monthly caps                              |
| `team`     | Members, invites, roles, agents, the audit log                       |
| `apps`     | Connected app manifests, menu entries, session handoff, destinations |
| `audition` | Games, their cue sheets, who may open them, takes and choices        |
| `games`    | Houses and their keys, what a game tells of its work, words, access  |
| `reports`  | Bugs and ideas on their way to Reflex, the form, My reports          |

- Each module owns its routes, its tables and its client screens; modules talk through exported functions, not tables.
- The shell owns navigation, the realtime socket, the scroll, toasts and the ways into a report.
- A module appears in the navigation only once it has a screen; nothing links to a screen that does not exist.

- A module is closed to connected apps unless it opens groups to them, with the scope their reads and their writes
  need: generation, music and sound `jobs:read` / `jobs:run`; the Library `assets:read` / `assets:write`; hosted
  providers `models:read`. The Playground, Brainstorming, favourites and agent access are members' alone
  (public-api.md, What an app reaches).

## Repository layout

- One repository, Yarn workspaces: `apps/studio` (the Worker and the app); later `packages/sdk` and the CLI.
- `apps/studio/src/server`: the Worker entry, the Hono app, the caller middleware, errors and the environment.
- `apps/studio/src/client`: the app entry, the router and the screens that belong to no module (sign-in).
- `apps/studio/src/shell`: rail, bottom bar, phone bar, page bar and the navigation registry.
- `apps/studio/src/design`: the room tokens, the room hook and the controls (pills, chips, composer).
- `apps/studio/src/modules/<module>/{server,client}`: each module's routes and tables, and its screens.
- `apps/studio/src/shared`: what both sides read (the API's error codes, roles, telemetry).
- `apps/studio/migrations`: D1 migrations, generated from the tables, applied in order.

## Auth

- better-auth on D1 with two ways in: Google, and a sign-in link by e-mail; a session cookie on the studio origin.
- A session is read with its person in one statement, as each statement of a request is a trip to the database.
- A session ends a week after its last use: once a day a request renews it, in the database and in the browser's cookie.
- Only invited e-mail addresses may sign in; any other is refused with a page that says so.
- Roles: `owner` (team, keys, caps, apps, model defaults) and `member` (everything else).
- Agents sign in through the CLI by a device code a member approves; agent tokens are scoped and revocable.
- Studio workers register by request; a member approves the machine, which then holds its own token.

### Admission

- Admission is decided at every sign-in, before a session is made; a refused person gets no user record.
- A person with a role is admitted; a removed member has no role and is refused unless invited again.
- An open invite for the person's e-mail admits them with the invite's role and is used up.
- With no owner yet, only the e-mail in `STUDIO_OWNER_EMAIL` is admitted, as the owner (default).
- Without `STUDIO_OWNER_EMAIL` and with no owner, every sign-in is refused and an incident is logged.
- E-mails compare trimmed and lower-cased; an e-mail is trusted when Google verified it or a sign-in link to it was used.
- A refusal sends the browser to `/sign-in?error=NOT_INVITED`, which says so and names no one.
- A person needs a verified e-mail; an unverified one is refused the same way.
- The owner may sign in with further addresses (`STUDIO_OWNER_SIGN_IN_EMAILS`, a secret, comma separated): a Google
  account whose verified address is one of them signs in as the owner, linked to the owner's account, never a new member.

### Sign-in link by e-mail

- `POST /api/auth/sign-in/magic-link` with `{ email }` mails a one-time link to that address, 10 minutes long;
  `GET /api/v1/sign-in/methods` answers `{ google, email }`, the ways in this studio offers.
- A link is mailed only to an e-mail admission would let in (an owner to be, a member, an open invite); for any
  other the answer is the same and nothing is sent, so the form tells no one who is invited.
- Admission is asked before the link exists, so an e-mail it would refuse writes nothing to the database.
- The answer goes out before the link is made and mailed, so the wait tells no one either.
- Opening the link verifies the e-mail and signs the person in through admission, as Google does.
- The studio mails from `sign-in@studio.takken.io` through Cloudflare Email Service (the `SIGN_IN_EMAIL` binding);
  without the binding the form is not offered and the route does not exist (`404`).
- An e-mail is mailed at most 3 links in any minute and 10 in any 24 hours (default).
- The mail is written down in the statement that counts the earlier ones, so asks at one moment never pass the most.
- Past the most the answer is the same, nothing is sent, and the log says which allowance was used up.
- The mail never logs the address; a refusal by Email Service is logged with its code.
- Whoever holds the account's Cloudflare credentials can write a link into D1 instead of mailing it
  (`scripts/operator-sign-in.ts`); it is opened through admission like a mailed one and written only to a file.

### What the sign-in door answers

- better-auth is reached through one door (`authDoor.ts`), which names every path and field the studio's pages use.
- Those paths are `POST /sign-in/social`, `/sign-in/magic-link` and `/sign-out`, and `GET /callback/google` and
  `/magic-link/verify`.
- Any other path is `404`, whatever better-auth offers, so a new version of it opens nothing by itself.
- A body is JSON of at most 4 KB, counted as its bytes come; past that it is `413`, and with a field unknown `400`.
- One network posts at most 20 times a minute (`AUTH_RATE_LIMIT`) (default); the next is `429`.
- A network is an IPv4 address or the /64 of an IPv6 one, as Cloudflare names it; Cloudflare counts per location.
- better-auth's own limiter is off: it counts by the visitor's address, which the studio does not keep.
- What a Google sign-in must remember travels in an encrypted cookie of the browser that began it.
- better-auth may store at most 1 KB for a sign-in under way; more is refused and logged as an incident.

### Sign in for development

- Under `vite dev` only, `POST /api/v1/development/sign-in` with `{ email }` signs that person in.
- It answers only a request to a loopback host (`localhost`, `127.0.0.1`, `[::1]`); any other is `404`.
- It goes through admission like Google does, so an uninvited e-mail is refused there too.
- A build replaces the module with nothing; CI scans the built files for its route and label and fails on either.

## What a stranger may write

Every record lies in one database, so whatever somebody without a session can add has a size and a number.

| Table                                      | Who gets a row in                                  | Size          | Number                          |
| ------------------------------------------ | -------------------------------------------------- | ------------- | ------------------------------- |
| `verification`, `signInLinkMail`           | an e-mail admission would let in                   | 1 KB          | 10 a day for an e-mail          |
| `user`, `account`, `session`, `auditEntry` | who admission lets in                              | a profile     | one a sign-in                   |
| `workerRegistrationRequests`               | any computer                                       | 32 KB         | 50 waiting, 5 of a network      |
| `studioAgentLogins`                        | any agent                                          | a short label | 500 waiting, kept for a day     |
| `studioAgentTokens`, `studioAuditLog`      | an agent a member approved                         | a short label | one an approval                 |
| `workerLogs`                               | a machine the owner let in                         | 4 KB a line   | no ceiling: the size is watched |
| `graphicsJobs`, `studioWorkers`            | a machine the owner let in, in rows that are there | 2 MB          | none of its own                 |
| `auditionGame`                             | a game, with the key the owner gave                | 1.5 MB        | one sheet a game                |

- A stranger's body is read no further than its ceiling, and counted as it comes: a length it claims is not believed.
- A limit by network slows one network down; a ceiling on the rows holds whoever asks.
- A new door without a session gets a ceiling on its body, on each field it keeps and on its rows.
- Every row of a member or a connected app names who it is for; their words are as long as their module says.
- Where a module says nothing, D1's 2 MB a row is the most, and the size of the database is what is watched.

### The size of the database

- D1 holds 10 GB and no more; past it every write fails, a sign-in too.
- Every five minutes the studio clears sign-ins, sessions and requests to join that have had their time.
- At the same moment it writes the database's size down for the day, as D1 answers it (`meta.size_after`).
- Past 40 percent it logs an incident, once a day.
- A day that grows by more than 100 MB and five times the usual day logs an incident, once (default).
- The usual day is the median of the last 14.

### A database that is too busy

- Once the queries of ten seconds cost D1 too much, it refuses every query for some seconds, whoever asks
  (`D1 DB is overloaded`). One wide search by hand is enough.
- Each query is then asked again until D1 takes it, up to eight times within 11.5 seconds (default). D1 ran none of what
  it refused, so a write is safe to repeat.
- A blip, such as a lost connection, is asked again at once, twice.
- When that did not help, the route answers `503` with `Retry-After` ([Shape](./public-api.md#shape)) and logs an incident.
- `retryableD1` does this, and `database()` has it inside, so no caller has to think of it.
- R2 refuses a file now and then too. `retryTransientR2Op` asks it five times; the route then answers the same `503`, and
  the incident names R2 (`r2`), never the database (`d1`).

## Worker pool and fair queue

- Eligibility and claiming follow the minis worker-pool rules (kind, engine, VRAM, idle, paused, compare-and-set).
- Each worker has an owner (the member who approved it) and a sharing setting: `team` (default) or `owner only`.
- A free worker looks through the 50 oldest jobs it fits and picks by turn, not by age alone:
  - jobs of its owner first, on its owner's own machine (default);
  - then the requester least recently served by the pool, so one person's batch never starves another's;
  - then the oldest job of that requester.
- Every dispatch logs its reasons (`studioDispatch`), as today.

## Worker relocation

- The worker wire (`/graphics/api/workers/...`) is frozen: a released studio-worker works against any studio.
- Every `welcome` carries `canonicalUrl`, the studio's origin: where workers should connect.
- A worker whose URL differs probes `GET <canonicalUrl>/graphics/api/workers/:id/probe` with its own token; only a
  `200` naming its own id moves it. It keeps the old URL beside the new one.
- A moved worker that cannot reach or is refused by the new URL before its first welcome there returns to the old URL.
- A probe that fails leaves the worker where it is; it tries again on its next welcome.

## Hosted providers

- Provider keys are Worker secrets, one per provider, shared by the team.
- Each provider has a monthly cap in euros, set by the owner; the check and reservation are one statement.
- Spend is recorded per call with its requester, so the owner sees spend per member and per provider.

## Realtime

- One socket per browser: the Durable Object pushes invalidations (`jobsChanged`, `workersChanged`, `reviewChanged`).
- Data always travels over HTTP; polling is the safety net when the socket is down.

## Environment

- Bindings: `STUDIO_DB` (D1), `STUDIO_ASSETS` (R2), `WORKER_CONNECTIONS` (the Durable Object), `ASSETS` (the app).
- Bindings: `SIGN_IN_EMAIL` (send e-mail, sender `sign-in@studio.takken.io`).
- `RUNA_RELAY` is where Runa's relay takes the words to be written, and the secret `RUNA_WEBHOOK_SECRET` signs them
  ([brainstorming](../008-brainstorm/brainstorming.md#words)); her relay holds the same secret as `STUDIO_WEBHOOK_SECRET`.
- `REFLEX_PROJECT` is the studio's project at Reflex, and the secret `REFLEX_SITE_KEY` the key of its sites
  ([reports](../012-reports/reports.md#reflex)).
- Bindings, limits: `AUTH_RATE_LIMIT`, `REGISTER_REQUEST_RATE_LIMIT` (by network), `CLIENT_LOG_RATE_LIMIT` (by member).
- Variables: `STUDIO_ORIGIN`, `STUDIO_OWNER_EMAIL`; secrets: `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`.
- `apps/studio/cloudflare.config.ts` declares the Worker: its bindings, variables, routes and Durable Object.
- Development takes every key in `.dev.vars` over those values; every other mode ignores the file.
- Secrets stay out of the config: a declared secret must exist before a deploy, and most are optional.
- Without `BETTER_AUTH_SECRET` outside development, every authenticated route answers `503` and logs an incident.

## Dependencies

- No version younger than three days enters a `yarn.lock`, direct or indirect, by Renovate or by hand.
- Yarn holds it back: `npmMinimalAgeGate` in `.yarnrc.yml`, for the prototypes' lock file as well.
- Each scope in `npmScopes` names that age too: Yarn gives one that names none a single day.
- Yarn holds a version behind a tag (`next`, `canary`) to no age, `latest` aside, so no package is asked for by one.
- The shared Renovate preset (`webbertakken/.github`) waits as long, and gives the reason.
- A security fix does not wait for its age: `npmPreapprovedPackages` then names its exact version.
- A package comes in by an install that somebody asked for. Bun would run a script that imports a missing one with
  the newest npm has under that name; `auto = "disable"` in the `bunfig.toml` of the folder it runs in makes it an error.
- `@studio` is somebody else's on npm, so `npmScopes` in `.yarnrc.yml` sends it to an address that cannot answer.
- `yarn <program>` runs the installed one. `npx` would take the newest there is, however young.

## Observability

- `telemetry` facade with trace, transient, degraded and incident channels; Sentry for Workers.
- Every decision point and failure logs with a recognisable scope; no silent path.
- One facade, `shared/telemetry.ts`: a closed `TelemetryScope` union, one JSON line per entry, `once` and `changeOnly`
  rate keys, and `background` for fire-and-forget promises.
- A logged error says what caused it, and leaves out the values that a failed query was asked with: they hold what people
  wrote.
- Tests read entries through `installTelemetrySink` (`src/test/telemetrySink.ts`), never console prose.
