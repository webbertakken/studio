# Models and profiles

The model registry is the operator-managed catalog of what the studio can generate with, and how. It
holds models, reusable task profiles and per-game bindings in D1, so choosing or tuning a model is a
dashboard edit rather than a code change, and every worker offer carries exactly the model and
settings the operator configured.

The operator-facing reference (field lists, UI walkthrough, quickstart) is
[`apps/studio/docs/model-registry.md`](../../../apps/studio/docs/model-registry.md). This spec
states what the registry is and the rules it keeps.

## Concepts

- **Model** (`studioModels`): one generatable model. It names its `kind` (`image`, `llm`,
  `audio_stt`, `audio_tts`, `video`, `mesh`, `svg`, `model_convert`, `sound`, `music`, `audio_judge`), the `engine` that serves it
  (`sd-cpp`, `llama-cpp`, `onnx`, `torch`, `convert`, `sa3-cpp`, `ace-music` or `synthetic`), the files a worker downloads
  (`filesJson`), CLI defaults (`cliDefaultsJson`), `vramGbEstimate`, capability sets, per-model
  default settings, the latest static and live check results, and `enabled`. A chat model's CLI
  defaults carry its `contextSize` and the `chatTemplateKwargs` every request gets (such as
  `{ "enable_thinking": false }`); the studio passes them to the worker as they are. An `sd-cpp`
  model that offloads its weights to the CPU (`offloadToCpu`) also memory-maps them
  (`"mmap": true`), so a job keeps them as reclaimable page cache rather than a pinned copy in RAM
  ([measurements](../../../apps/studio/docs/model-registry.md#memory)). An image model's CLI
  defaults may set `keepWarmSeconds`: a worker that knows it keeps the model loaded that long after
  a job, so the next picture skips the load ([warm models](./worker-pool.md#warm-models)); absent
  or 0, every job loads the model as before.
- **Mesh model** (`kind: mesh`, `engine: torch`): turns a picture into a GLB on the worker's torch
  engine (`~/Repositories/studio-worker/docs/engines/torch.md`). Its CLI defaults name its `pipeline` (`pixal3d`,
  `trellis2`, `hunyuan3d` or the chain `trellis2_ultrashape`), its device-memory budget `maxVramGib` (the worker caps the run at it;
  `vramGbEstimate` covers it plus the CUDA context), sampling `steps` and guidance `cfgScale`, and
  optionally `resolution`, `lowVram`, `decimationTarget` and `textureSize` (40 000 triangles and
  1024 px when absent). It downloads no files: the pipeline fetches its own weights at pinned
  revisions. Its capabilities are `image` and `seed`. The registry's mesh models, measured on an RTX
  4090 next to the worker's shared models (budgets: the peak plus about 0.8 GiB):

  | id              | pipeline    | `maxVramGib` | `vramGbEstimate` | `steps` | `cfgScale` | `resolution` | `lowVram` |
  | --------------- | ----------- | ------------ | ---------------- | ------- | ---------- | ------------ | --------- |
  | `pixal3d`       | `pixal3d`   | 15           | 15.5             | 12      | 7.5        | 1024         | true      |
  | `trellis2`      | `trellis2`  | 8            | 9                | 12      | 7.5        | 512          | true      |
  | `hunyuan3d-2.1` | `hunyuan3d` | 14.5         | 15               | 30      | 5          | 256          | false     |

- **Chained mesh model** (`trellis2-ultrashape`, pipeline `trellis2_ultrashape`, migration 0019): one job of three
  stages on one worker, so the meshes between the stages never leave its disk.
  - **Shape** (TRELLIS.2) makes the shape from the picture and removes the picture's background once.
  - **Refine** (UltraShape 1.0) sharpens the shape's geometry; it is a switch, on by default.
  - **Texture** (TRELLIS.2) paints the shape, simplifies it to `triangles` and writes the GLB.
  - Its parameters (below) are the worker's model options, one group per stage, a key per option:

    | Key                  | Group   | Level    | Values                   | Default |
    | -------------------- | ------- | -------- | ------------------------ | ------- |
    | `shape_resolution`   | Shape   | basic    | 512, 1024 or 1536        | 512     |
    | `shape_steps`        | Shape   | advanced | whole, 1 to 50           | 12      |
    | `shape_guidance`     | Shape   | advanced | 0 to 20                  | 7.5     |
    | `refine`             | Refine  | basic    | on or off                | on      |
    | `refine_steps`       | Refine  | basic    | whole, 1 to 100          | 50      |
    | `refine_guidance`    | Refine  | advanced | 0 to 20                  | 5       |
    | `refine_resolution`  | Refine  | advanced | whole, 256 to 1024       | 1024    |
    | `refine_latents`     | Refine  | advanced | whole, 4096 to 16384     | 16384   |
    | `triangles`          | Texture | basic    | whole, 10 000 to 400 000 | 40 000  |
    | `texture_size`       | Texture | basic    | 512, 1024, 2048 or 4096  | 1024    |
    | `texture_steps`      | Texture | advanced | whole, 1 to 50           | 12      |
    | `texture_resolution` | Texture | advanced | 512 or 1024              | 512     |

  - A group whose name, in lower case, is the key of one of its toggles is a stage that can be switched off: that
    toggle is the stage's switch (`refine`), and a run with it off sends `refine: false` and none of its other keys.
  - The group names, in lower case, are the stages its worker reports (`shape`, `refine`, `texture`;
    [stage progress](./worker-pool.md#stage-progress)).
  - `triangles` stops at 400 000 here (the worker takes 1 000 000): the GLB must pass the 25 MiB upload cap.
    The largest measured, 400 000 triangles with 4096 px textures, is 14.9 MB.
  - `refine_latents` and `refine_resolution` stop at their defaults here (the worker takes 32768 and 1536):
    beyond them the Refine stage passes the model's budget, and a setting that always fails is none.
  - Its budget `maxVramGib` is 11 and its `vramGbEstimate` 11.5: the Refine stage peaks at 9.8 GiB on an RTX 4090
    (Shape 3.1 GiB, Texture 2.7 GiB). A run takes about 8 minutes (Shape 130 s, Refine 230 s, Texture 90 s).

- **Conversion model** (`kind: model_convert`, `engine: convert`): `tf2onnx`, seeded by migration
  0076, turns a published classifier into ONNX and gates it on the worker's CPU
  ([model conversion](./model-conversion.md)). It downloads no files and needs no VRAM
  (`vramGbEstimate: 0`); its capabilities are `source`, `opset`, `gateSet` and `references`.
  Only the conversion route queues its jobs.
- **Sound model** (`kind: sound`, `engine: sa3-cpp`): `stable-audio-3-small-sfx`, Stable Audio 3
  Small SFX, seeded enabled by migration 0086, makes a sound effect from words as a WAV on the
  worker's GPU (sa3.cpp's `sa3-generate`). Its five files, pinned by revision and `sha256`, are the
  `tokenizer`, `text-encoder` (T5Gemma), `conditioner`, `diffusion-model` (the DiT) and `vae`
  (the autoencoder of the DiT's encoding), 1.71 GB together. Its CLI defaults are `steps` 8,
  `cfgScale` 1, `width` and `height` 0 (meaningless for sound, required by the worker's parser) and
  `maxSeconds` 60, the longest sound it makes (a sound model must name one, of at most 120);
  `vramGbEstimate` is 3 (about 2.0 GB at its peak on
  an RTX 4090, plus room). Its capabilities are `prompt`, `seconds`, `seed`, `loop` and `ext`.
  Licence: Stability AI Community License, Gemma terms for its text encoder; each worker's operator
  accepts them by switching the model on in their worker. Only the SFX tool queues its jobs
  (a connected app's sound tool).
- **A varied sound** starts from another sound instead of noise: `initAudioUrl`, a WAV of this studio or one written into the request (`data:audio/wav;base64,...`, 4 MB at most, [one a machine reads](./generation-queue.md#the-most-a-job-may-ask), kept as a [run input](./generation-queue.md#run-inputs)), and `denoise`, how far to go from it, above 0 to 1 (the worker goes halfway when absent). The SFX routes take both; a reroll keeps them. ElevenLabs takes neither.
- **Music model** (`kind: music`, `engine: ace-music`): `ace-music-v1-flash`, ACE Music V1 Flash, seeded enabled by
  migration 0010, makes a song with vocals or an instrumental from a description and lyrics, up to ten minutes, as
  48 kHz stereo mp3 on the worker's GPU (ACE Music's own `acemusic` service, kept warm between songs:
  studio-worker `docs/engines/acemusic.md`). It names no files: the program downloads its own weights. Its CLI
  defaults are `maxSeconds` 600, `keepWarmSeconds` 600 and `maxVramGib` 12 (the worker plans its service for a
  12 GiB card at most), with `cfgScale`, `steps`, `width` and `height` 0 for the worker's parser;
  `vramGbEstimate` is 11 (6.4 GiB held warm, 10 GiB at a song's peak on an RTX 4090). Its capabilities are
  `caption`, `lyrics`, `duration`, `seed`, `score`, `bpm`, `keyscale`, `timesignature`, `loop`, `ext` and
  `options` (`WorkerMusicTaskPayload`, `shared/types/music.ts`; migration 0014). How it runs (the score, the
  language model's sampling per stage, the audio solver) is its [parameters](#parameters), the options its service
  validates, ranged as the service ranges them. A song is stored as mp3; a loop (at most 120 s) as 16-bit wav, since mp3 pads its ends. The worker reports
  what the model planned (seed, length, tempo, key, metre, language, score) as the job's `generationMeta`.
  Licence: ACE Music v1 Flash Community License: commercial use is free under US$500k yearly revenue, and a product
  others use shows "ACE Music", linked to https://acemusic.ai, where its music is made or played (Make: Music does);
  each worker's operator accepts it by switching the model on, and the worker's seed does. Only Make: Music queues
  its jobs.
- **SVG model** (`kind: svg`, `engine: torch`): `unlimited-svg`, Baidu's Unlimited-SVG (MIT), seeded enabled by
  migration 0089, turns a picture into a structured SVG drawing on the worker's torch engine
  (`~/Repositories/studio-worker/docs/engines/torch.md`, "The svg kind"). Its CLI defaults name the pipeline
  `unlimited_svg` and `maxVramGib` 13.5 (a 12.6 GiB peak on every picture measured on an RTX 4090, plus room);
  `vramGbEstimate` is 14; `steps` 1, `cfgScale` 1, `width` and `height` 2048 are required by the worker's parser
  and unused. It downloads no files: the pipeline fetches its own weights at a pinned revision.
  Its capabilities are `image` and `temperature`. Only SVG runs queue its jobs ([playground](./playground.md#svg)).
- **Torch image model** (`kind: image`, `engine: torch`): `ideogram-4.6-dev`, Ideogram 4.6 dev, seeded enabled by
  migration 0009, makes a picture from words, or edits a reference picture (`refImageUrl`) by them, on the worker's
  torch engine (`~/Repositories/studio-worker/docs/engines/torch.md`, "The image kind"), FP8 weights with the
  model's own magic prompt. Its CLI defaults name the pipeline `ideogram46`, `steps` 12 and `maxVramGib` 12.5 (an
  11.5 GiB peak on a 1024x768 picture and an edit, 12.04 GiB on a 1184x880 edit, measured on an RTX 4090, plus
  room); `vramGbEstimate` matches that budget at 12.5 (migration 0011), since a worker takes a job only when its
  free memory less a 1 GiB reserve covers the estimate;
  `cfgScale` 1 is required by the worker's parser and unused (no guidance). It downloads no files: the pipeline
  fetches its own weights at a pinned revision. Its capabilities are `prompt`, `refImage`, `seed`, `widthHeight`
  and `ext`; a job with a mask or an init picture is refused. It fills Change, and Remove by name like the other
  mask-free removers: the reference picture and "Remove the <object>…", never a mask. Licence: Ideogram 4.6
  Non-Commercial, free commercial use under US$1M annual revenue, never as a hosted model service. The weights are gated: a worker
  whose operator has not accepted the licence and kept a Hugging Face token fails its job, retried elsewhere.
- **Capability**: a slug naming one input a model can take, per kind. The catalog is
  `apps/studio/src/shared/types/capabilities.ts` (for images: `prompt`, `negativePrompt`,
  `initImage`, `refImage`, `denoise`, `cfgScale`, `samplingMethod`, `steps`, `seed`, `widthHeight`,
  `ext`) and is mirrored one-to-one in the worker's Rust types.
- **Supported and exposed fields**: `supportedFields` is what a model can take; `exposedFields` is
  the subset surfaced in the UI. `exposedFields ⊆ supportedFields` always holds.
- **Task profile** (`studioTaskProfiles`): a reusable task shape with `requiredFields`, inputs,
  outputs, default settings and an optional `defaultModelId`. A model is compatible with a profile
  when `requiredFields ⊆ model.exposedFields`.
- **Per-game setting** (`studioGameSettings`): the binding of `(gameId, profileKey)` to a profile,
  an optional model (null means the profile's default) and override JSON.
- **Model source** (`ModelSource`): the resolved, JSON-serialised download-and-run description a
  worker receives on every offer (`resolveModelSourceFromDatabase`). Only enabled models with a
  known engine resolve.

## Parameters

- **Parameter schema** (`parameterSchemaJson`, migration 0014; `shared/types/modelParameters.ts`): each input a model
  takes beyond its task's typed fields, declared with its `key` as the model spells it (a dot nests it:
  `sampling.music.top_k`), `label`, `help`, `level` (`basic` shows up front, `advanced` behind Options), `group`,
  `type` and its original `default` (null: the model decides, said by `defaultWords`). A `number` has `min`, `max`,
  `step` and `whole`; a `choice` its `choices`; a `toggle` is on or off. The studio draws every control from it,
  as ComfyUI's widgets are drawn from a node's declared inputs; a stored schema is checked on save (each default
  fits, each key once). The defaults and ranges are the model's own: ACE Music's come from its service's
  `validate_options`, `SAMPLING_DEFAULTS` and `SAMPLING_RANGES`.
- **Picture models** (migration 0015): every `sd-cpp` image model declares steps and guidance (basic), and the
  sampler, scheduler, noise (eta), clip skip, random numbers, picture guidance and skip-layer guidance (advanced);
  Flux models add their distilled guidance. Steps, guidance and sampler default to the model's own CLI defaults, the
  rest to `sd-cli`'s. An option beyond steps, guidance and sampler runs the picture without a warm model.
- **Overrides** (`modelParameterOverride`, migration 0016): a default of a parameter kept apart from the schema, so
  the original stays visible beside it and clearing an override returns to it, in three layers: the team's, each
  member's own and each connected app's own. A model save never writes them; removing a model removes them.
- **Precedence**: in the studio a job takes the member's own override, else the team's, else the model's original; a
  job a connected app queues (its handed token or its server token) takes the app's own instead of a member's. A
  value the request asks for wins over all three. An agent's own overrides are its member's.
- **Reading and setting**: `GET /generation/models/:id/parameters[?for=app:<id>]` answers each parameter with
  `original`, `team`, `own` (the caller's, or that app's) and `current`, and names whose `own` is (`mine` or
  `app:<id>`); `PUT /generation/models/:id/parameters/:key` `{ value, for?, reason? }` sets one for `for`: `mine`
  (the default: the caller's own, an app's when an app calls), `team` or `app:<id>` of an app there is; `value:
  null` clears it. Any member sets the team's, their own or any app's, and so their agent (`yarn studio model
  params`, `model param set`, `model param clear`, each with `--for`); an app sets and reads only its own (`403`).
  The value is checked against the schema, and every change is audited (`modelParameterDefaultChanged`, with whose
  override it is as `for`: `team`, `member:<id>` or `app:<id>`, and its key, from, to, original and reason).
- **In the composer** each control says its default and whose it is (yours, the team's, the model's); a value typed
  in can be made your default or the team's, and the nearest override reset: yours, else the team's.
- **Every job of a model** carries its caller's defaults: queueing lays them under the task's own `options`, for picture,
  music and mesh tasks, whichever route queued it (`POST /generation/jobs/create` included).
- **A task's options**: a request names the parameters it sets (`parameters`, by key), checked against the model's
  schema before anything is queued (a key it lacks or a value outside its range is refused with `400`, naming it);
  the overrides lie under the asked values, and the take keeps the result. The task carries them as `options`,
  nested as the model spells them, and the worker passes them to the model untouched, refusing for good any key
  outside its engine's short allowlist (studio-worker `docs/local-api.md`, Model options).
- **A picture run's options** (`runRole`): a run of a role names its parameters too; they are checked against the
  schema of the registry model its local route runs (`localModelOf`) and carried as the task's `options`, the
  caller's defaults laid under them on queueing. A hosted route refuses them: its provider sets its own.
- **A 3D run's options**: a run names its parameters too (playground.md, "3D"), checked against its model's schema,
  the caller's defaults laid under them; the run keeps the result and its task carries it as `options`. A mesh model
  that is one run declares no parameters, so its runs carry none.

## Offer composition

When a manifest job is promoted or retried, settings layer from lowest to highest precedence:

1. the manifest's per-job defaults on the `GraphicsJob`;
2. the chosen model's default settings;
3. the profile's settings;
4. the per-game overrides for `(gameId, profileKey)`.

Layers 2 to 4 apply only when a per-game setting exists for the job's `profileKey`; otherwise the
manifest defaults stand. The result is stored as the job's `task` with its `modelSource` (see
[generation-queue.md](./generation-queue.md)). Both are required on every offer; a job without them
fails rather than being filled with defaults.

Each manifest job names its `profileKey` (Game of Elements: `creature-t2` for T2 jobs, `creature-t3`
for T3 jobs), and the key is persisted on the job row, so the operator's per-game bindings for those
keys apply on promotion and retry. A job that names no key resolves under `default`.

## Verification

- **Static check** (`runStaticCheck`, `routes/models.ts`) runs on every create and update and on
  `POST /models/:id/verify-static`: it sends `HEAD` to each file URL, validates the CLI defaults for
  the engine (for example `sd-cpp` needs `cfgScale`, `steps`, `width`, `height`; `torch` needs a
  known `pipeline`, a positive `maxVramGib` no larger than `vramGbEstimate`, and no files; a model of kind
  `audio_judge` needs a `pipeline` that ends in `_judge` and none of the four numbers a picture is drawn by; `convert`
  needs kind `model_convert`, no files and a `vramGbEstimate` of 0; `sa3-cpp` needs kind `sound`,
  one file of each of its five roles and a positive `cliDefaults.maxSeconds`; `ace-music` needs kind `music`, no
  files and a `cliDefaults.maxSeconds` above 0 and at most 600) and
  checks `exposedFields ⊆ supportedFields`. An `sd-cpp` model whose CLI defaults set `offloadToCpu`
  without `"mmap": true` (absent or `false`) fails it with
  `cliDefaults.offloadToCpu without mmap: sd-cli pins a copy of every weight in RAM for the whole job; add "mmap": true to cliDefaults`.
  The result, `{ ok, checkedAt, fileSizes?, error? }` (every failed check joined with `; `), is
  stored on `staticCheckJson`. A failed static check is a warning, never a refusal: the model is
  saved as sent, and the Models page shows the red `✗ static` badge and the error in its edit
  drawer.
  A create whose id is taken answers `409` before the check runs, so it sends no `HEAD`.
- **Live check**: `POST /models/:id/verify-run` queues the smallest reasonable job for the model's
  kind (`buildVerificationTask`; for `model_convert`, the guesser's conversion gated on one
  drawing a word without references; confirmed by Webber, 2026-11-09) under `gameId = '_verification'` and returns
  immediately. When a worker completes it, the completion route writes
  `{ ok, ranAt, sampleAssetKey }` to `liveCheckJson`. A live badge therefore needs a compatible
  worker online. A job whose result is JSON leaves no file, so its model's check names none.

## Adding models

- Operators create and edit models, profiles and bindings through the registry routes
  (`/graphics/api/models`, `/profiles`, `/games/:gameId/settings`). Models live in the global Models
  section; profiles and per-game bindings live in the graphics tool's Settings tab.
- `POST /models/from-huggingface` (`huggingFace.ts`) turns a pasted HuggingFace link into a
  single-file `sd-cpp` image model: a direct file link is used as is, and a repository link is
  resolved through the HuggingFace API to exactly one weight file (`.safetensors`, `.gguf`,
  `.ckpt`), otherwise the candidates are listed. The link is `HEAD`-verified and the model appears
  in every model picker immediately. Multi-file models are edited in the registry editor.
- Every model added through the registry (`POST /models`, `POST /models/from-huggingface`) records
  who added it (`addedBy`): the actor label (`StudioActor.label`, as the audit log shows it: a
  person's display name, or an agent token's label such as `agent-cli (on behalf of 7d3e91ab)`).
  Editing a model never changes it. The Models section's left list shows "Added by: <name>" under
  each model; models added before it was recorded, and those seeded by migrations, show "Added by:
  unknown" (the audit log holds no model-added event to backfill from).
- The registry routes answer with the views in `shared/registry/views.ts` (`ModelView`,
  `ProfileView`, `GameSettingView` and each route's answer type), which the routes satisfy and the
  Settings UI decodes: every call goes through `studioFetch(path, decoder, init)`
  (`useStudioFetch`), so a misshapen answer is a failed call (logged as an incident) and never a
  value; a call whose answer carries nothing passes `noAnswer` and its body is never read. A refusal
  is read through `ErrorBody` (its `error`, else the status text, else `HTTP <status>`). A model's
  or a profile's kind and a model's engine and file roles are lists a newer server can grow: a list
  answer drops the model or profile holding a newer one, logged once, because a fallback could be
  saved back as a different model; a single answer holding one is refused. The
  `studio-fetch-unchecked-answer` dialect gate bans a type argument on `studioFetch`.
- Deleting a profile referenced by a per-game setting answers `409` with the references. Deleting a
  model that any profile binds (a profile's `defaultModelId` or a per-game binding's `modelId`)
  answers `409` and names them in `referencedBy` (`profile:<id>`, `game:<gameId>:<profileKey>`); an
  unbound model deletes.
- Migrations seed a baseline with `INSERT OR IGNORE`: `z-image-turbo-q4_k_m.gguf`, `sdxl-inpaint`,
  `qwen-image-edit`, `qwen-image-edit-2511`, `qwen-image-edit-2511-lightning` (disabled until every
  worker applies LoRA files, studio-worker 0.4.19), `lama-removal`, `flux2-klein-4b-removal`,
  `krea2-turbo` / `krea2-raw`, `qwen-image-2512` and `ideogram-4.6-dev` models, `qwen3.5-9b-vision` (Apache-2.0, the
  Glimpse pre-screen; seeded disabled, an admin enables it), the `image-t2i-768x512` and
  `image-i2i-768x512` profiles, Game of Elements bindings, `tf2onnx` and
  `stable-audio-3-small-sfx`. Synthetic models are never seeded; an
  operator adds one for GPU-free smoke tests.
- A retired model is disabled (`enabled = 0`), never deleted, so the jobs that name it keep their
  history: `qwen-image-2.1-removal` (Qwen Research License, research use only) is disabled and no
  longer resolves for new work.

## Language models

The studio workers run no text-only language model, for now. A model of kind `llm` is a
vision-language model: it declares the `images` capability, and every `llm` job carries at least one image. Text
work is done by agent sessions and comes in through a connected app's own imports, each read by the rules its
job had.

- **Registry:** an `llm` model without `images` in its supported fields is refused on create and on
  update (`text_llm_forbidden`), and a stored one is never enabled.
- **Queue:** an `llm` job without images is refused before it is queued (`text_llm_forbidden`).
- **Gate:** `yarn lint` (dialect gates) fails when a text-only `llm` route or job kind reappears in
  `apps/studio`: the clue and estimate job routes, the Playground chat and a text `llm` task.
- **Vision-language models stay:** the Glimpse pre-screen (`qwen3.5-9b-vision`) and any other image
  understanding run on the worker pool as before.
- **Brainstorming's words** are the one exception, and it is not on the workers: they are written
  by a hosted model on Workers AI, called by the studio Worker through its `AI` binding, never
  queued ([brainstorming](../008-brainstorm/brainstorming.md#words)). The ban covers the models the studio workers
  run.

## Rules

- Workers route strictly by `modelSource.engine`; an engine not compiled into a worker is an error,
  never a fallback to synthetic.
- The synthetic engine runs only for models whose engine is `synthetic`, which is an explicit
  operator choice.
- Adding a capability slug extends the typed union, the runtime `ALL_*_CAPABILITIES` list and the
  matching worker task payload together; a unit test keeps the union and the list in step.

## Decisions

- **The registry lives in D1, operated from the dashboard.** Models, profiles and bindings change
  without a deploy, and every offer is composed from what the operator last saved.
- **Four layers, operator on top.** Code supplies sensible defaults, the model and profile refine
  them, and a per-game override always wins, so an operator can fix one game without touching
  others.
- **`task` and `modelSource` are required on the wire.** A job the studio cannot describe fully
  fails visibly instead of generating with silent defaults.
- **Compatibility is a capability subset test.** Profiles declare what they need and models declare
  what they expose, so model pickers filter to working combinations without per-model code.
- **Text-only language models are forbidden in the studio, for now** (Webber, 2026-10-16). Opus in
  our harness is far better at text work than any model the workers can run, so clue drafting, clue
  solving and word estimates moved to Opus sessions in Spinner and come in through CLI imports.
  Revisit this if that changes.
- **Brainstorming's words come from Workers AI** (Webber, 2026-11-14). A brainstorm needs words
  within a second or two; a model on the workers took 5 to 18 s a job and shares each worker's one
  job slot with the pictures. Workers AI answers in about a second and fits the account's free
  daily neurons. The ban on text-only models on the studio workers stands.
- **Parameters come from a schema, passed through the worker** (Webber, 2026-12-14). The studio has maximum
  control over how a model runs, changing the worker once: each model declares its parameters, the studio draws its
  controls and checks the values, and the worker passes them on. ComfyUI is not adopted as a runtime, only its idea
  of controls drawn from declared inputs.
- **Vision-language models are allowed** (Webber, 2026-10-16). They make sense of images
  automatically, on the studio's own workers, where a harness session would have to be handed every
  picture.
- **Models are verified twice.** A cheap static check catches dead links and malformed defaults on
  save; a live job proves a real worker can run the model end to end.
- **Offloading without mmap is warned about, not refused** (Webber, 2026-10-21). Without `--mmap`,
  `--offload-to-cpu` pins 14 to 23 GB of a worker machine's RAM for a whole job; the static check
  flags it red and names the fix, and an admin who means it can still save the model.
