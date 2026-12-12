# Studio worker token lifecycle

How a studio GPU worker authenticates, and how to rotate / revoke its credentials. Verified against
`src/modules/generation/server/workerAuth.ts` and `routes/workers.ts`.

> Note: there is **no shared `WORKER_BOOTSTRAP_TOKEN`**. The platform moved to per-worker
> registration secrets + per-worker minted auth tokens (see the `graphicsSchema.ts` comment
> "Replaces the shared token flow"). Everything below is per-worker — there is no long-lived shared
> secret to rotate.

## Credentials

| Credential          | Where stored                                              | Used by                                   |
| ------------------- | --------------------------------------------------------- | ----------------------------------------- |
| Registration secret | hashed as `registrationSecretHash` on the pending request | `GET /workers/register-requests/:id` poll |
| Worker auth token   | hashed as `authTokenHash` on the `studioWorkers` row      | every `requireWorkerToken` HTTP call + WS |

Tokens are only ever stored **hashed** (`hashToken`, SHA-256); the plaintext exists only on the
worker machine. Comparisons are constant-time (`constantTimeEqual`).

## Registration (bootstrap)

1. Worker generates its own registration secret locally, hashes it, and
   `POST /workers/register-request` (no auth, per-IP rate-limited) with `installId`,
   `registrationSecretHash`, `capabilities`.
2. Worker polls `GET /workers/register-requests/:id` presenting the registration secret as a Bearer
   token (verified against `registrationSecretHash`).
3. Operator approves in the dashboard → `POST /workers/pending/:id/approve` creates the
   `studioWorkers` row with an unguessable placeholder token hash, in the same D1 batch as the
   decision (`WorkerRegistrationStore`). A request is decided once: a second approve or reject
   answers `409`.
4. Every poll of `GET /workers/register-requests/:id` after approval derives the token
   (`deriveWorkerAuthToken`: HMAC-SHA-256 of the worker id keyed by the registration secret), stores
   its hash on both the worker row and the request, and returns it. Every poll derives the same
   token, so a repeat poll never invalidates one the worker already holds.

## Rotation

- **Registration secret**: a new registration produces a new secret, and so a new worker and token.
  Polling an approved request again returns the same token (step 4); it never rotates it.
- **Worker auth token**: to rotate deliberately, delete the worker (below) and re-register it. There
  is no token-refresh endpoint for a connected worker; a revoke + re-register guarantees the old
  token stops working immediately.

## Revocation — `DELETE /workers/:id`

Revocation is immediate and complete:

1. Deletes the `studioWorkers` row → every subsequent `requireWorkerToken` HTTP call fails
   `404 worker not found` (the hash is gone, so the token can never authenticate again).
2. Closes any **live** WebSocket session via the `WorkerConnections` DO with close code **4004
   `worker_deleted`** (`notifyWorkerDeleted` → `orchestrator.disconnectWorker`), and drops the
   session from the store so the deleted worker receives no further job offers on its already-open
   socket.

Locked down by tests:

- `WorkerConnections/orchestrator.disconnect.test.ts` — closes 4004 + removes from store.
- `WorkerConnections/doClient.test.ts` — `notifyWorkerDeleted` RPC shape + best-effort semantics.

## Upload hardening (task 7.2)

The one worker path still on HTTP, `POST /workers/:id/jobs/:jobId/complete` (multipart), enforces:

- **Job ownership**: the job must be `claimedBy` the calling worker, else `409`.
- **Media allowlist**: only known media extensions (webp/png/jpg/jpeg/gif/wav/mp3/ogg/mp4/webm) are
  accepted (`415` otherwise); SVG/HTML/JS are rejected. The stored R2 content-type is derived from
  the validated extension, never from the worker-supplied `file.type` (prevents stored XSS on the
  assets domain).
- **Size cap**: files over 25 MiB are rejected `413` before being buffered into memory / R2.

Locked down by `routes/queue.completeHardening.test.ts`.
