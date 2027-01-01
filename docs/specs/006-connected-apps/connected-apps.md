# Connected apps

A connected app is a separately deployed web app that adds tools to the studio and receives approved assets.
Minis is the first: its FTD editor, Glimpse pictures, doodle drawings, logic puzzles and game settings.

## Manifest

- An app serves its manifest at `https://<app origin>/.well-known/studio-app.json`.
- Fields:
  - `id`: lowercase slug, unique in the studio (`minis`).
  - `name`: shown in Apps (`Minis`).
  - `origin`: the app's origin; every entry and destination must be on it.
  - `icon`: an SVG URL on the origin, shown at 20 px.
  - `entries`: its tools, each `{ id, label, path, game? }`; `game` names the game it is a tool of, as the game's house
    tells it ([games](../011-games/games.md#the-games-half)).
  - `scopes`: the API scopes the app asks for (`assets:read`, `jobs:run`, `review:write`, ...).
  - `destinations`: asset kinds it accepts, each `{ id, label, kinds, endpoint }`.
  - `manifestVersion`: `1`.
- The studio validates the manifest with a schema; an invalid one is refused with every error named.

## Registration

- The owner adds an app by its origin under Settings → Apps; the studio fetches and validates the manifest.
- The owner sees the scopes and destinations and approves them; the studio then issues the app a signing secret,
  shown once and kept sealed (AES-GCM under a key derived from the studio's secret).
- An added app waits as `pending`, hidden from members; an approved one is offered in the App store; a `disabled` one
  hides again.
- The studio re-reads every manifest hourly and on demand; a change of scopes needs the owner's approval again: new
  scopes wait as `pendingScopes`, dropped ones are withdrawn at once.
- A re-read that fails keeps the last good manifest and records why (`readErrors`).
- The owner can disable or remove an app; its tools disappear and its tokens stop working at once.
- Approving new scopes keeps the signing secret; the owner replaces a lost one with `POST /api/v1/apps/:id/secret`,
  shown once, and the old one stops verifying at once.

## App store

- The owner offers an approved app to people, each by name, under Settings → Apps ("Who may install it"):
  `PUT /api/v1/apps/:id/members/:memberId`; `DELETE` withdraws the offer and the install with it. The owner needs no
  offer.
- Each person installs an offered app themselves on the Apps page (`/apps`): `POST /api/v1/apps/:id/install`, and
  removes it with `DELETE`; only a person in the studio does, never an agent or an app (`403`). One not offered is
  refused `403 app_not_allowed`; an app not approved `404`.
- `GET /api/v1/apps` answers each app with `installed` for the person asking; the owner reads every app and, for each,
  `allowedMembers`; everyone else reads only the approved apps offered to them.
- The Apps entry shows in the rail foot and in More only while an app is offered; each change is audited
  (`app.member_allowed`, `app.member_withdrawn`, `app.installed`, `app.uninstalled`).
- When the app store came, each owner kept the apps approved so far, installed (migration 0017); everyone else waits
  for an offer.

## In the shell

- No app has a place of its own in the menu. Chosen by Webber (2027-01-01).
- A tool of a game stands on that game's page, beside its name, whether or not the game told of any work; the game then has
  something to make. All tools of an app stand in Apps, those without a game there alone.
- Only the tools of approved apps that the person installed show.
- The menu marks Games while a game's tool is open, and Apps while another is.
- An entry opens at `/apps/<appId>/<entryId>/<rest>` and renders the app in a full-height iframe.
- A page that came to the studio under the same name (Benchmarks) opens there once its app no longer has the entry, with
  the query it was asked for.
- The iframe is sandboxed: `allow-scripts allow-same-origin allow-forms allow-downloads allow-popups`.
- The app must answer with `Content-Security-Policy: frame-ancestors <studio origin>`.
- The page bar names the entry; the frame fills the rest of the page edge to edge.
- Loading shows the shell's skeleton; an app that does not say `app:ready` within 10 s shows an error state with
  Retry and Open in new tab.

## Session handoff

- The app never sees the member's session cookie; it gets an app token instead.
- On load the studio posts `studio:session` with an app token to the iframe, by `postMessage` to the app's origin only.
- An app token is a JWT signed by the studio (EdDSA), audience the app id, subject the member, the approved scopes,
  15 minutes long.
- The app asks for a fresh one with `app:token` before expiry; the studio answers with `studio:session`.
- The app's backend verifies tokens against `https://<studio>/.well-known/jwks.json` and calls the public API with it.
- `GET /api/v1/me` with the token answers whom it names: their id, name and e-mail as the studio holds them. The e-mail is
  the one they signed in with, verified; the name is their own words, so an app never tells people apart by it.
- The studio mints one with `POST /api/v1/apps/:id/token`, for a member's own session only, once they installed the app
  (`403 app_not_installed`; the owner needs no install): its scopes are those
  approved for the app that the member holds too, never `team:write`; an app acts as a member, never as the owner.
- The signing key is Ed25519, derived from the studio's secret, so nothing is stored and every isolate signs alike.
- An app's backend gets a token of its own for work no member asks for in the moment (a queue it keeps, a read in
  the background) with `POST /api/v1/apps/:id/server-token`: its body signed like a delivery (`studio-signature`
  under the app's signing secret), its time within 5 minutes of the studio's.
- That token acts for the studio's owner with the member role and the app's approved scopes, 15 minutes long like a
  handed one; the backend asks again before it expires, and nothing else needs storing on either side.
- An unknown or unapproved app, or a wrong, stale or missing signature, is refused alike: `401 app_signature_invalid`.
- A token stops working the moment its app is disabled or removed, its scopes are withdrawn, its member leaves, or its
  member (not the owner) removes the app or loses the offer.
- Both sides check `event.origin` and `event.source` on every message; anything else is dropped and logged.
- A job an app queues, with either token, takes the app's own model parameter overrides in place of a member's
  (models-and-profiles.md, "Parameters"); an app sets them with its own token, or a member sets them for it.

## Messages

| Direction    | Type              | Payload                                                   |
| ------------ | ----------------- | --------------------------------------------------------- |
| app → studio | `app:ready`       | `{ version }`                                             |
| studio → app | `studio:session`  | `{ token, expiresAt, member: { id, name, role }, theme }` |
| app → studio | `app:token`       | `{}`                                                      |
| app → studio | `app:navigate`    | `{ path }`: the studio mirrors it in its address bar      |
| studio → app | `studio:navigate` | `{ path }`: back and forward in the studio                |
| app → studio | `app:notify`      | `{ level, message }`: shown as a studio toast             |
| studio → app | `studio:theme`    | `{ theme }` when the member changes it                    |

- `expiresAt` is an ISO 8601 instant.
- `app:navigate` paths start with one `/`; the studio shows them under the entry whose path holds them most closely
  (`/apps/<appId>/<entryId>/<rest>`), or on the current entry when none does; its own back and forward are sent as
  `studio:navigate` with the app path, and a move the app made itself is never sent back.
- An app's own move replaces the studio's address, as the frame already added its step to the history; an app follows
  `studio:navigate` by replacing its own page, so each move is one press of Back.
- `app:notify` levels are `info`, `success`, `warning` and `error`; a toast names its level in words and its app.
- An app that cannot be handed a session shows the error state with Retry, like one that is not ready.

## Destinations

- An asset a reviewer approves can be sent to a destination whose `kinds` include the asset's kind.
- `POST /api/v1/apps/:id/destinations/:destinationId/deliveries` with `{ asset: "<project>/<kind>/<name>" }`
  (scope `assets:deliver`) sends the asset's newest file.
- The studio posts `{ deliveryId, destinationId, asset: { key, project, kind, name, url, contentType, bytes },
  versions, provenance, creditLine }` with `idempotency-key: <deliveryId>` and
  `studio-signature: t=<unix seconds>,v1=<hex HMAC-SHA-256 of "<t>.<body>">` under the app's secret.
- A `2xx` delivers it; a `4xx` (but `408` and `429`) fails it at once with the app's answer as the reason.
- A delivery retries with backoff (1 min, 5 min, 30 min, 2 h, 12 h), then fails; each attempt is in the audit log.
- The asset shows its deliveries (`GET /api/v1/deliveries?asset=`): sent, delivered, failed with the app's reason,
  with Send again (`POST /api/v1/deliveries/:id/send-again`), which starts the attempts over.
- The five-minute cron attempts every due delivery; a disabled or removed app's deliveries fail.
- Job deliveries: `POST /generation/jobs/create` and `POST /generation/runs` take `deliverTo: { app, destination }`;
  the destination is checked (an approved app, a destination taking the file's kind) or refused `400 bad_deliver_to`.
- A job's or run's delivery starts, once, the first time its state is read as done (`GET /generation/jobs/:id`,
  `GET /generation/runs/:id`), sent by the member who queued it; a refused start (no file yet) starts on a later read.
- Queuing a job again with `deliverTo` delivers its next file again, to the latest target; the target is remembered
  once the job reads as queued, so a read in between never sends the old file.
