# Model registry, task profiles, and per-game settings

> Spec: [models and profiles](../../../docs/specs/009-generation/models-and-profiles.md).

This doc explains the registry the studio uses to drive image / LLM / audio / video generation, how
the orchestrator turns a queued job into a worker offer, and what the operator can configure from
the global **Models** page and a game's graphics **Settings** tab.

## The three tables

```
studioModels         studioTaskProfiles      studioGameSettings
─────────────        ──────────────────      ──────────────────
id (slug)            id (slug)               (gameId, profileKey)  PK
displayName          displayName             profileId  → studioTaskProfiles.id
kind                 kind                    modelId    → studioModels.id  (nullable)
engine               requiredFields          overridesJson
files                inputs                  updatedAt
cliDefaults          outputs
supportedFields      settings
exposedFields        defaultModelId
defaultSettings      enabled
staticCheck
liveCheck
enabled
```

- **`studioModels`** — every model the studio can put on a queued job. Lists the downloadable files
  the worker has to fetch, the engine that should serve it (`sd-cpp` / `llama-cpp` / `synthetic`),
  the CLI defaults that go into the worker's `--cfg-scale` / `--steps` / `-W` / `-H` flags, and the
  per-model capability sets:
  - `supportedFields` — what the model _can_ take.
  - `exposedFields` — the subset the operator wants surfaced in the UI.
    `exposedFields ⊆ supportedFields` is enforced.
- **`studioTaskProfiles`** — reusable task shapes. A profile's `requiredFields` is the predicate
  used to filter compatible models: `requiredFields ⊆ model.exposedFields`. `settings` are profile-
  level defaults the orchestrator layers under per-game overrides.
- **`studioGameSettings`** — per-game binding from a `profileKey` to a chosen profile + model +
  override JSON. Studio game jobs carry no `profileKey` today, so the resolver always looks up
  `(gameId, 'default')`; the seeded `creature-t2` / `creature-t3` bindings are not reached.

## Offer composition (Phase F)

Whenever a job is promoted / created / retried the orchestrator runs the resolver in
`apps/studio/src/worker/modules/graphics/imageTaskResolver.ts`:

```
1. Manifest defaults from `GraphicsJob`
     (defaultNegativePrompt, defaultDenoise, defaultWidth, ...)
        ▼
2. studioModels.defaultSettings for the chosen modelId
        ▼
3. studioTaskProfiles.settings for the chosen profileId
        ▼
4. studioGameSettings.overrides for (gameId, profileKey)   ← highest
        ▼
   WorkerImageTaskPayload (negativePrompt, initImageUrl, denoise,
                            cfgScale, samplingMethod, w, h, steps,
                            seed, ext)
```

The resulting payload is JSON-stringified into `graphicsJobs.task` so the orchestrator can ship it
on the next `offer` frame without recomputing anything.

`task` + `modelSource` are **required** on every `JobClaimResponse`. A queued row that lacks either
causes the orchestrator to mark the job `failed (non-retryable)` with a clear `lastError` — no
fallback, no synthesised defaults.

## Verification

### Static check (runs on every model save)

`runStaticCheck` in `routes/models.ts` (`POST /models`, `PATCH /models/:id`, and the on-demand
`POST /models/:id/verify-static`):

- HEAD each `files[].url`, capture `Content-Length`.
- Validate `cliDefaults` shape for the chosen engine (e.g. `sd-cpp` needs
  `cfgScale + steps + width + height`).
- Confirm `exposedFields ⊆ supportedFields`.
- Warn when an `sd-cpp` model sets `offloadToCpu` without `"mmap": true` ([Memory](#memory)); the
  model still saves.

Result is persisted on `studioModels.staticCheckJson` so the UI shows a green / red badge per row.

### Live check (operator clicks "Verify (live)" on a model row)

`POST /models/:id/verify-run` uses `buildVerificationTask` (in `verification/`) to synthesise the
smallest reasonable job for the model's kind:

- image: 2 steps, 256×256, fixed prompt
- llm: 4-token completion of `"ping ->"`
- audio_stt: a short public WAV
- audio_tts: `"verification"`
- video: half-second clip, 256×256

The route enqueues the job with `gameId = '_verification'`, `model = <modelId>`, and ID
`verify-<modelId>-<ts>`, notifies the WorkerConnections DO, and returns `{ verificationJobId }`
immediately (it does **not** block-poll). When a worker completes the job, the multipart
`/workers/:id/jobs/:jobId/complete` route in `routes/queueWorkerRoutes.ts` detects
`gameId === '_verification'` and writes `{ ok, ranAt, sampleAssetKey }` to
`studioModels.liveCheckJson`, flipping the "✓ live" badge. An operator therefore needs at least one
compatible worker online for the live badge to turn green.

## Seeding

Migration `migrations/graphics/0017_seed_registry.sql` lands the baseline rows on a fresh database:

- `studioModels`: `z-image-turbo-q4_k_m.gguf`.
- `studioTaskProfiles`: `image-t2i-768x512`, `image-i2i-768x512`.
- `studioGameSettings` for `game-of-elements`: `creature-t2` → t2i profile + z-image-turbo +
  negative-prompt override; `creature-t3` → i2i profile + z-image-turbo + negative-prompt +
  `denoise: 0.55`.

Later seed migrations add more models: `sdxl-inpaint` (`0019`), `qwen-image-edit` (`0023`),
`lama-removal` (`0024`), `flux2-klein-4b-removal` (`0041`), `krea2-turbo` / `krea2-raw` (`0056`),
`qwen-image-edit-2511` (`0057`), `qwen-image-2512` (`0059`) and `qwen-image-edit-2511-lightning`
(`0060`, seeded disabled until every worker runs studio-worker 0.4.19, which applies LoRA files).
Every statement is `INSERT OR IGNORE`, so re-running a seed migration on a populated DB is a no-op.
`0056` also disables the single-file `krea2-gguf-krea2_turbo_bf16-q8_0` Add-from-HuggingFace import,
which lacks the text encoder and VAE Krea 2 needs.

`0074` memory-maps the weights of every `sd-cpp` model that offloads them to the CPU (see
[Memory](#memory)).

`0091` retires `qwen-image-edit` (Qwen-Image-Edit-2509): `qwen-image-edit-2511` and its Lightning
variant succeed it for every edit role. The row stays, disabled, because published photo sets name
it in their provenance; its open jobs are closed.

Synthetic models (`synthetic-image`, `synthetic-llm`, ...) are **not seeded**. An operator who wants
`synthetic-image` in the dashboard (smoke-tests / GPU-free verification) adds the row from the
Models page. Without the row, no job ever asks for synthetic.

## Memory

An `sd-cpp` model's `cliDefaults` decide how much of the worker machine's RAM a job holds. The
worker turns `offloadToCpu` into `--offload-to-cpu`, `mmap` into `--mmap` and `maxVramGib` into
`--max-vram` (`build_sdcli_args` in studio-worker's `src/engine/sdcpp.rs`).

- **`offloadToCpu` always comes with `"mmap": true`.** Without `--mmap`, `--offload-to-cpu` copies
  every weight into pinned host memory the GPU driver maps (`/dev/nvidiactl` in `smaps`) and holds
  it for the whole job; the kernel cannot reclaim it. With `--mmap`, the weights stay page cache of
  the model files, which the kernel reclaims under pressure, and only the VAE decode's compute
  buffer is pinned, for its last seconds.
- Measured on an RTX 4090 with studio-worker's own `sd-cli` (stable-diffusion.cpp `2f88688`), at
  1024 x 1024 with each model's defaults, peak pinned host memory without and with `--mmap`:

  | Model                            | Without `--mmap`                         | With `--mmap` |
  | -------------------------------- | ---------------------------------------- | ------------- |
  | `qwen-image-2512`                | 13.6 to 19.3 GB                          | 5.8 GB        |
  | `krea2-turbo`                    | 16.0 GB                                  | 5.7 GB        |
  | `krea2-raw`                      | 16.0 GB                                  | 5.7 GB        |
  | `qwen-image-edit`                | 19.7 GB                                  | 5.9 GB        |
  | `qwen-image-edit-2511`           | 22.9 GB                                  | 5.9 GB        |
  | `qwen-image-edit-2511-lightning` | over 18.6 GB (stopped at 16 GB free RAM) | 6.7 GB        |

  Every complete pair gave a pixel-identical picture at the same wall time.

- Read a job's memory from `/proc/<pid>/smaps`, split by mapping. `VmRSS` counts the driver mapping
  twice (as `RssFile` and `RssShmem`), so a 14 GB job reads as 28 GB there, and `RssAnon` misses it
  altogether.

## Capability slug catalogue

Single source of truth lives in `src/shared/types/capabilities.ts` and is mirrored 1:1 in
`studio-worker/src/types.rs` (camelCase on the wire). Adding a slug means:

1. Extend the typed union for that kind.
2. Extend `ALL_*_CAPABILITIES` (the runtime catalogue).
3. Extend the matching `Worker*TaskPayload` wire field.

The vitest spec next to the file enforces the typed union and the runtime list stay in lock-step.

## No-fallback policy

- `MultiEngine::dispatch_with_source` routes strictly by `ModelSource.engine`. If the requested
  engine isn't compiled into this worker binary, the dispatch errors with
  `no `<engine>` engine compiled into this worker`, not a fallback to synthetic.
- Synthetic models (`source.engine == Synthetic`) still route to the synthetic engine. This is an
  explicit operator choice, not a fallback.
- Top-level `prompt + ext` on the claim are gone; the worker reads from `task` only. `JobClaim.task`
  and `JobClaim.model_source` are required at the type level.

## Models page and Settings tab UX

Models are studio-wide: the global `/models` page lists them. A game's `GraphicsApp.tsx` has two
tabs, **Library** and **Settings**; Settings holds the **Task profiles** and **Per-game** sections.

- **Models** (`/models`): list of `studioModels`. Edit drawer surfaces every field — including the
  capability check-list, file list, CLI defaults JSON, and per-model setting defaults. Buttons:
  - **Save** — re-runs the static check.
  - **Verify (live)** — enqueues a minimal verification job.
  - **Delete** — refused with 409 + `referencedBy` when the model is bound to a profile or
    game-setting.
- **Task profiles**: list of `studioTaskProfiles`. The model picker filters to compatible-only by
  computing `requiredFields ⊆ model.exposedFields` server-side.
- **Per-game**: dropdown of declared `profileKey`s for the current game. Each row shows a profile
  picker + a compatible-model picker + a JSON overrides editor. "Reset to manifest default" deletes
  the row so the job's own defaults take over.

## What still has hard-coded defaults

These currently live in code; future work moves them into D1 too.

- The **manifest's per-job fields** (`defaultModel`, `defaultWidth`, `defaultHeight`,
  `defaultNegativePrompt`, `initImageAsset`, `defaultDenoise`). They seed the D1 binding on first
  boot but the operator can override every one from the Per-game tab.

> The studio is **local-worker only** — the old Gemini cloud generator (`/generate-cloud` + the
> cloud/local provider toggle) has been removed. Every model is a registry row run by the local
> studio worker. New models can be added straight from a HuggingFace link on the global Models page.

## Operator quickstart

```
1.  Run migrations (yarn workspace @app/studio wrangler d1 migrations apply STUDIO_DB --local).
2.  Open the studio and sign in.
3.  Models page (`/models`): review the seeded `z-image-turbo-q4_k_m.gguf`
    row, hit "Save" to re-run the static check.
4.  A game's graphics Settings tab, Task profiles: same — confirm both seeded profiles list
    z-image-turbo as compatible.
5.  Same tab, Per-game: confirm `creature-t2` and `creature-t3` bindings
    show the seeded overrides.  Tweak the negative prompt + denoise
    here.
6.  Library tab: queue a few test jobs.  Workers receive an offer
    with `task` carrying `negativePrompt`, `initImageUrl` (for T3),
    and `denoise`.
```
