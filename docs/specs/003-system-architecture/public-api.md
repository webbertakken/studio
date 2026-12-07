# Public API

Everything the UI does goes through the public API, so agents and connected apps can do it too.

## Shape

- Base path `/api/v1`; JSON in and out; files as multipart in and as streams out.
- Callers: a member's session (cookie), an agent token, an app token (Bearer); one middleware resolves all three.
- Every route names its scope; a token without it is refused `403` with `{ error, code: "scope_missing", scope }`.
- Errors are `{ error, code }` with a stable `code`; a transient infrastructure failure is `503` with `Retry-After`.
- Lists page by cursor (`?cursor=`, `limit` up to 100) and answer `{ items, nextCursor }`.
- A breaking change makes `/api/v2`; `/api/v1` keeps working until no caller used it for 30 days.

## Resources

| Resource     | Routes                                                                                                      | Scope                           |
| ------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Runs         | `POST /runs` (role, mode, inputs), `GET /runs/:id`, `GET /runs`                                             | `jobs:run`, `jobs:read`         |
| Jobs         | `GET /jobs`, `GET /jobs/:id`, `POST /jobs/:id/cancel`                                                       | `jobs:read`, `jobs:run`         |
| Assets       | `GET /assets`, `GET /assets/:id`, `GET /assets/:id/versions/:n`, `POST /assets`                             | `assets:read`, `assets:write`   |
| Review       | `GET /review/queues`, `GET /review/queues/:id/next`, `POST /review/verdicts`, `DELETE /review/verdicts/:id` | `review:read`, `review:write`   |
| Content sets | `GET /content-sets`, `POST /content-sets`, `POST /content-sets/:id/moves`                                   | `content:read`, `content:write` |
| Models       | `GET /models`, `GET /roles`                                                                                 | `models:read`                   |
| Workers      | `GET /workers`                                                                                              | `workers:read`                  |
| Destinations | `POST /assets/:id/deliveries`, `GET /assets/:id/deliveries`                                                 | `assets:deliver`                |
| Me           | `GET /me`                                                                                                   | any caller                      |
| Members      | `GET /members`, `PATCH /members/:id` (role), `DELETE /members/:id`                                          | `team:read`, `team:write`       |
| Invites      | `GET /invites`, `POST /invites` (email, role), `DELETE /invites/:id`                                        | `team:read`, `team:write`       |
| Invite link  | `GET /invites/by-token/:token`: the invited e-mail, its inviter and whether it is open                      | none                            |

- `team:write` is the owner's alone: a member's session lacks it, and no agent or app token is ever given it.
- Without a session, a route that needs one answers `401` with `{ error, code: "signed_out" }`.

- A run is the one way to run a model (the minis "run a role" service): the studio picks the route, local or hosted.
- A run's price is in its answer before it runs: `POST /runs?dryRun=true` answers `{ price, route, model }`.

## SDK

- `@studio/sdk`: typed client for every route, generated from the route schemas; used by the CLI and the minis app.
- The SDK validates answers with the same schemas, so a changed API fails loudly in the caller's tests.
