# System architecture

## Shape

- One Cloudflare Worker (Hono) serves the API under `/api/v1` and the single-page app (Vite, React) as static assets.
- D1 (`STUDIO_DB`) holds every record; R2 (`STUDIO_ASSETS`) holds every file; nothing is kept on a worker.
- A Durable Object (`WorkerConnections`) holds the studio workers' WebSockets and the browsers' realtime sockets.
- Studio workers are the `studio-worker` Rust app on the team's machines; they pull work over the WebSocket.
- Hosted providers (BFL, Replicate, apiframe, ElevenLabs) are called by the Worker through one gateway.
- Connected apps are separate deployments; they embed in the shell and call the public API with a handed-off token.

## Modules

| Module | Owns |
| --- | --- |
| `make` | Playground modes: image, edit, SVG, 3D; music and sound |
| `library` | Assets, versions, favourites, search, downloads |
| `review` | Review queues, verdicts, undo, audit |
| `content` | Content sets, lifecycle, provenance, credit lines |
| `jobs` | The generation queue, states, reasons, the activity feed |
| `workers` | Joining, sharing, dispatch, liveness, contribution |
| `models` | Registry, roles, benchmark, conversion |
| `hosted` | Provider gateway, costing, monthly caps |
| `team` | Members, invites, roles, agents, the audit log |
| `apps` | Connected app manifests, menu entries, session handoff, destinations |

- Each module owns its routes, its tables and its client screens; modules talk through exported functions, not tables.
- The shell owns navigation, the realtime socket, the scroll, toasts and the bug report.

## Auth

- better-auth on D1 with Google sign-in; a session cookie on the studio origin.
- Only invited e-mail addresses may sign in; any other is refused with a page that says so.
- Roles: `owner` (team, keys, caps, apps, model defaults) and `member` (everything else).
- Agents sign in through the CLI by a device code a member approves; agent tokens are scoped and revocable.
- Studio workers register by request; a member approves the machine, which then holds its own token.
- Local development has a "Sign in for development" path on loopback only, never in a build (CI scans for it).

## Worker pool and fair queue

- Eligibility and claiming follow the minis worker-pool rules (kind, engine, VRAM, idle, paused, compare-and-set).
- Each worker has an owner (the member who approved it) and a sharing setting: `team` (default) or `owner only`.
- A free worker looks through the 50 oldest jobs it fits and picks by turn, not by age alone:
  - jobs of its owner first, on its owner's own machine (default);
  - then the requester least recently served by the pool, so one person's batch never starves another's;
  - then the oldest job of that requester.
- Every dispatch logs its reasons (`studioDispatch`), as today.

## Hosted providers

- Provider keys are Worker secrets, one per provider, shared by the team.
- Each provider has a monthly cap in euros, set by the owner; the check and reservation are one statement.
- Spend is recorded per call with its requester, so the owner sees spend per member and per provider.

## Realtime

- One socket per browser: the Durable Object pushes invalidations (`jobsChanged`, `workersChanged`, `reviewChanged`).
- Data always travels over HTTP; polling is the safety net when the socket is down.

## Observability

- `telemetry` facade with trace, transient, degraded and incident channels; Sentry for Workers.
- Every decision point and failure logs with a recognisable scope; no silent path.
