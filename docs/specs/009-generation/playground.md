# Playground

The Playground (`/__prototype__`, the studio's default page) is where an operator tries the studio's
models on anything, outside a game. A toolbar on its left switches between **modes**; each mode runs
the studio's existing models through the same machinery the games use, so what works here works in a
game, and the other way round.

## Modes

| Mode           | What it does                                                                     |
| -------------- | -------------------------------------------------------------------------------- |
| **Image**      | upload a picture or generate one from a prompt, then iterate on it with a prompt |
| **Edit image** | draw a shape on a picture and say what happens to it: change it or remove it     |
| **3D**         | upload a picture and turn it into a 3D model, shown in a 3D viewer               |

The toolbar is a vertical list of the modes, each an icon with its name; the chosen mode is in the
address (`?mode=image|edit|3d`, `image` by default; any other mode, an old `chat` link included,
shows Image) and is remembered per account on the browser like the chosen game. Keyboard: the modes
are buttons in one group, arrow keys move between them.

## Running a role

Every picture the Playground makes runs a **model role** (`/models`, chosen on the [picture benchmark](./picture-benchmark.md)):
`generate` for a new picture, `change` for an iteration or a changed shape, `remove` for a removed
shape. One service, **run a role**, is the only way the studio runs one, for the Playground and the
Find the Differences editor alike:

1. **Which model**: the operator's manual choice when there is one, else the one resolver
   (`resolveModelRole`): the game's override, else the global default. The Playground is a game to
   the resolver (`__prototype__`) with no overrides, so it follows the global defaults. A model
   whose production route does not take the role's mode is refused before anything runs.
2. **Where it runs**: a local route queues a job for the studio workers (generation-queue.md); a
   hosted route submits one call through the hosted gateway (hosted-models.md), under its provider's
   monthly cap (BFL €10, Replicate €5), reserving the estimate before sending.
3. **What it is given**: `generate` a prompt; `change` the picture, the instruction and, for a
   shape, its box and mask; `remove` the picture, the object's name and the shape's box and mask.
   The words are the request shapes the benchmark measured (hosted-models.md, "Requests").
4. **Where the picture lands**: one asset name per run, `<game>/image/<runId>`, whether a worker or
   a provider made it; a run's state is read the same way for both (queued, running, done, failed
   with the reason, refused with the reason).

**Price first**: before an operator runs a hosted model, the button names the call's price, the
route's listed price for the mode on that day (hosted-models.md, "Costing"), and a local model says
it is free. A refused call (no key, cap reached, an impossible request) says why and costs nothing.

## Image

- **Start**: **Upload** a picture (PNG, JPEG or WebP, the submission checks), or **Generate** one
  from a prompt with the Generate model (the global default, or any model whose route generates,
  chosen in a picker that names each one's price).
- **Iterate**: on the shown picture, a prompt and **Iterate** run `change` on the whole picture; the
  result is a new iteration. The Change model is the default, any model whose route edits may be
  chosen.
- **Iterations**: a thread of pictures, oldest first; **◀** and **▶** step through them, and every
  new iteration (a generate, an upload, an iterate, an edit) joins the thread after the shown one.
  The thread survives a reload (it is stored per account).
- **Size**: a finished picture records the size the model made, read from the picture itself (a
  model may answer another size than the one asked for); an edit's mask is drawn at it.
- **States**: a run in flight shows as a placeholder with its model and elapsed time; a failed or
  refused run shows its reason and keeps the shown picture. A failed run on the workers follows its job when the job
  is run again (Jobs, Run again): pending while it runs, then done or failed anew. A hosted call is never run again:
  `POST /playground/images/:id/again` asks its provider anew, with the same words, model and picture, at that day's
  price. The picture keeps its place and follows the new call. An edit's mask is not kept, so an edit is refused. A
  pending local run says when a machine took it (`startedAt`).
- **Reading**: `GET /playground/api/images` lists the whole thread, oldest first; `?newest=<n>` (1 to 500) answers the
  part a page shows: the `n` newest pictures, every picture that is not done and the one `with` names, each with its
  whole work (the picture it began with and every change made of it).
  `GET /playground/api/images/:id` answers one picture; whoever waits for a picture reads that one.
  Make reads the newest 60, so a refresh costs what they show, however long the thread is.

## Edit image

- **Shape**: draw one shape on the shown picture, as in the Find the Differences editor.
- **Prompt picks the role, live**: a prompt that starts with **change** runs `change`; one that
  starts with **remove** or **delete** runs `remove` (case and leading spaces ignored). The role and
  its model show beside the prompt as it is typed, before anything runs, and the operator can pick
  the role and the model by hand; a hand pick holds until the prompt is cleared.
- **What the model is told**: a change is given the whole prompt; a removal the prompt after its
  verb ("remove the red bicycle" removes "the red bicycle"). Both get the shape's box and mask.
- **Result**: the run's picture, the model's whole frame, **lands** (`landed`); the page then clips
  it to the shape and composites it onto the picture it was drawn on with the editor's compositor
  (colour-matched, re-aligned, feathered), and stores the composite as the new iteration (`done`). A
  composite is stored once. **◀ ▶** step back and forth.

## No chat

The Playground has no Chat: text-only language models are forbidden in the studio for now, as Opus
in our harness is far better at text work
([language models](./models-and-profiles.md#language-models)). The conversations saved before stay
in D1, unread.

## 3D

3D is Make's Create workflow (information-architecture.md, "Make"); these are its runs and routes.

- **Shown when it works**: Make offers 3D only once the registry holds an enabled model of kind `mesh`
  (models-and-profiles.md); with none, 3D is named as needing setup.
- **Models**: the enabled registered models of kind `mesh`, each run on the studio workers, so free.
  The chain `trellis2-ultrashape` is the default when it is enabled; else the first by display name.
  They run only here: no game is bound to a `mesh` model, and nothing they make is published.
- **Start**: a picture (PNG, JPEG or WebP, at most 8 MiB, the submission checks) and **Create**.
  A picture of a single object on a plain or transparent background works best; a transparent background is kept,
  any other is removed by the model.
- **Run**: one `mesh` job (generation-queue.md) for the chosen model, with the picture as its input
  (`imageUrl`, served to its worker by the run-input route while the job is queued or running) and a fresh seed.
  Several runs may be queued; each is its own row in the history.
- **Settings**: a run names its model's parameters (`parameters`, a JSON object by key), checked against the model's
  schema before anything is queued: a key it lacks or a value outside its range is refused with `400`, naming it.
  The caller's defaults lie under the asked values; the run keeps the result and its task carries it as `options`.
- **States**: `pending`, then `done` or `failed` with the worker's reason, settled when the run is read.
  A pending run says whether a machine has taken it (`startedAt`) and the stage its worker last named
  (`progress`: the stage, its place among the stages and when it began; generation-queue.md, "A job's stage").
  A failed run follows its job when the job is run again (Jobs, Run again): pending while it runs, then done or
  failed anew.
- **Result**: a GLB (40 000 triangles and 1024 px textures unless its settings say otherwise, at most 25 MiB) stored
  in R2 under `__prototype__/mesh/<runId>`; the Playground serves it to its owner, the Library to the team.
- **Input**: the picture a run was made from is its owner's alone; the Library shows the team a picture of the model.
- **Reading**: `GET /playground/api/meshes/models` lists the models; `GET /playground/api/meshes` the account's runs,
  newest first, each with its model, seed, settings, state, stage and times; `POST /playground/api/meshes`
  (multipart: `file`, `modelId`, optional `parameters`) starts one; `GET /playground/api/meshes/:id/model` and
  `/picture` answer a run's GLB and picture to its owner.
- **Kept**: per account in D1 (`studioPlaygroundMeshes`): model, seed, settings (`parametersJson`, migration 0018),
  state, error, picture and GLB keys, times.

## SVG

An **SVG run** turns a picture into a structured, editable SVG drawing on a studio worker, for agents that need
shapes from a picture (icons, logos, flat art).

- **Reached by the CLI**: `yarn studio playground svg` ([agent access](../007-team/team.md)) and the routes below;
  the toolbar has no SVG mode (default).
- **Models**: the enabled registered models of kind `svg` (`unlimited-svg`, models-and-profiles.md); a run names
  one (`modelId`), else takes the first by display name; with none enabled a run is refused (`503`).
- **Start**: `POST /playground/api/svgs`, multipart: `file`, the picture (PNG, JPEG or WebP, at most 8 MiB, the
  3D checks), optional `modelId`, and optional `temperature` from 0 to 1 (`SvgTemperature`, 0 when absent:
  greedy, for flat art and diagrams; 0.5 to 0.8 suits photos).
  A bad picture is `422`, an unknown model or a temperature out of range `400`.
- **Run**: one `svg` job (generation-queue.md) for the model, with the picture as its input (`imageUrl`, served
  by the run-input route while the job is queued or running) and the temperature.
  A first run on a worker sets the model up first (about 10 minutes, 6.7 GB of weights).
- **States**: `pending`, then `done` or `failed` with the worker's reason, settled when the run is read, as a 3D
  run is; a failed run follows its job when the job is run again. A pending one says when a machine took it
  (`startedAt`).
- **Result**: the drawing, cropped to the picture and sized in its pixels, stored in R2 under
  `__prototype__/svg/<runId>` as `application/octet-stream`, so the public asset routes never render it.
- **Reading**: `GET /playground/api/svgs` lists the account's runs, newest first; `GET /playground/api/svgs/:id`
  answers one; `GET /playground/api/svgs/:id/drawing` answers the drawing to its owner (the Library to the team), as
  `image/svg+xml` with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`,
  `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment`.
- **Kept**: per account in D1 (`studioPlaygroundSvgs`): model, temperature, state, error, picture and drawing
  keys, times.

## Pace

- `GET /playground/pace?model=<id>` (registry ids, eight at most) answers how many runs wait for a machine, everyone's,
  and how many seconds each model usually takes once a machine has a run.
- The usual time is the median of the model's eleven newest finished runs, so one cold start does not move it. A model
  without finished runs has none, and Make then says the price alone.
- The queue is counted to 100; past that Make says "100 or more".
- The index `graphicsJobsFinished` holds all it asks: an answer reads some 130 rows at most for three models.
- Make keeps an answer for ten minutes, and asks at every refresh only while a run of the maker waits.

## Rules

- The Playground never touches a game's sets: it writes only its own iterations and conversations.
- Every run, local or hosted, is logged with its role, model, route and outcome
  (`studioPlayground`), and hosted calls keep the gateway's own logging. A 3D run is logged with its
  model and outcome; an SVG run is logged with its model, temperature and outcome.
- Tests and local runs never call a real provider (the gateway's fakes, hosted-models.md "Rules").
