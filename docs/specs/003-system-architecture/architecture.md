# System architecture

## Shape

- One Cloudflare Worker (Hono) serves the API under `/api/v1` and the single-page app (Vite, React) as static assets.
- D1 (`STUDIO_DB`) holds every record; R2 (`STUDIO_ASSETS`) holds every file; nothing is kept on a worker.
- A Durable Object (`WorkerConnections`) holds the studio workers' WebSockets and the browsers' realtime sockets.
- Studio workers are the `studio-worker` Rust app on the team's machines; they pull work over the WebSocket.
- Hosted providers (BFL, Replicate, apiframe, ElevenLabs) are called by the Worker through one gateway.
- Connected apps are separate deployments; they embed in the shell and call the public API with a handed-off token.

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

- Each module owns its routes, its tables and its client screens; modules talk through exported functions, not tables.
- The shell owns navigation, the realtime socket, the scroll, toasts and the bug report.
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
- Opening the link verifies the e-mail and signs the person in through admission, as Google does.
- The studio mails from `sign-in@studio.takken.io` through Cloudflare Email Service (the `SIGN_IN_EMAIL` binding);
  without the binding the form is not offered and the route does not exist (`404`).
- Asking for links is limited to 3 a minute from an address and 3 a minute for an e-mail (`SIGN_IN_RATE_LIMIT`)
  (default).
- The mail never logs the address; a refusal by Email Service is logged with its code.
- Whoever holds the account's Cloudflare credentials can write a link into D1 instead of mailing it
  (`scripts/operator-sign-in.ts`); it is opened through admission like a mailed one and written only to a file.

### Sign in for development

- Under `vite dev` only, `POST /api/v1/development/sign-in` with `{ email }` signs that person in.
- It answers only a request to a loopback host (`localhost`, `127.0.0.1`, `[::1]`); any other is `404`.
- It goes through admission like Google does, so an uninvited e-mail is refused there too.
- A build replaces the module with nothing; CI scans the built files for its route and label and fails on either.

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
- Bindings: `SIGN_IN_EMAIL` (send e-mail, sender `sign-in@studio.takken.io`), `SIGN_IN_RATE_LIMIT`.
- Variables: `STUDIO_ORIGIN`, `STUDIO_OWNER_EMAIL`; secrets: `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`.
- `apps/studio/cloudflare.config.ts` declares the Worker: its bindings, variables, routes and Durable Object.
- Development takes every key in `.dev.vars` over those values; every other mode ignores the file.
- Secrets stay out of the config: a declared secret must exist before a deploy, and most are optional.
- Without `BETTER_AUTH_SECRET` outside development, every authenticated route answers `503` and logs an incident.

## Dependencies

- No version younger than three days enters a `yarn.lock`, direct or indirect, by Renovate or by hand.
- Yarn holds it back: `npmMinimalAgeGate` in `.yarnrc.yml`, for the prototypes' lock file as well.
- Yarn holds a version behind a tag (`next`, `canary`) to no age, `latest` aside, so no package is asked for by one.
- The shared Renovate preset (`webbertakken/.github`) waits as long, and gives the reason.
- A security fix that cannot wait is Webber's to let in: `npmPreapprovedPackages` then names its exact version.

## Observability

- `telemetry` facade with trace, transient, degraded and incident channels; Sentry for Workers.
- Every decision point and failure logs with a recognisable scope; no silent path.
- One facade, `shared/telemetry.ts`: a closed `TelemetryScope` union, one JSON line per entry, `once` and `changeOnly`
  rate keys, and `background` for fire-and-forget promises.
- Tests read entries through `installTelemetrySink` (`src/test/telemetrySink.ts`), never console prose.
