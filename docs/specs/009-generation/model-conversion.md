# Model conversion

A **model conversion** turns a published classifier into the ONNX file a game ships, on a studio
worker, and proves it on a held-out **gate set** before anything is built on it. It is a generation
job like any other (the [generation queue](./generation-queue.md)): one `model_convert` job in, one
`.onnx` file and its **conversion report** out. Doodle Games is its first user: the guesser model,
`zarqankhn/quickdraw-345-tflite` converted with `tf2onnx` (games/doodleGames/docs/spec/RULES.md
§12.3).

## Vocabulary

- **Source**: the model to convert, `hf:<repo>@<revision>` plus the `file` in it; a revision is a
  full commit sha, never a branch.
- **Converter**: the tool that writes the ONNX file, with its `opset`: `tf2onnx` for TFLite.
- **Gate set**: held-out dataset drawings the conversion is scored on: `drawingsPerWord` raw
  drawings of every label, drawn uniformly by `seed` from the dataset.
- **Polarity**: how ink maps to the model's input: `inkOnDark` (ink 1.0 on 0.0, as the dataset's
  numpy bitmaps draw it) or `darkOnLight` (ink 0.0 on 1.0, as the model card states).
- **Recipe**: how a raw drawing becomes the 28 x 28 input, `quickdraw-issue-19`
  (games/doodleGames/docs/spec/RULES.md §12.3 "Input recipe").
- **Reference**: one gate drawing with its raw strokes and the recipe's raster, the fixture the
  game's own rasteriser is golden-tested against.

## The job

- Kind `model_convert` (`WORKER_TASK_KINDS`; the Rust `TaskKind::ModelConvert` in studio-worker),
  model `tf2onnx` in the registry (`engine: convert`, no files, `vramGbEstimate: 0`): it runs on the
  worker's CPU, in the worker's Python environment for conversions.
- The task:

  ```jsonc
  {
    "kind": "model_convert",
    "source": "hf:zarqankhn/quickdraw-345-tflite@f978d83cfc41fa3c76435a4c96417e055220c735",
    "file": "quickdraw_model_int8.tflite",
    "labels": "labels.txt",
    "converter": "tf2onnx",
    "opset": 13,
    "gateSet": { "dataset": "quickdraw-raw", "drawingsPerWord": 100, "seed": 3577 },
    "recipe": "quickdraw-issue-19",
    "polarities": ["inkOnDark", "darkOnLight"],
    "referenceCount": 20,
  }
  ```

- The studio refuses a task outside these bounds (`decodeModelConvertTask`), naming the field:
  `source` is `hf:<owner>/<repo>@<40 hex>`; `file` and the optional `labels` are relative paths in
  the repository without `..`; `opset` is a positive integer; `drawingsPerWord` is 1 to 1000 and
  `referenceCount` 0 to 100 (`ModelConversionLimits`); `seed` is a u32; `polarities` holds one or
  both, each once.
- `POST /graphics/api/model-conversions` with `{ gameId, task }` queues the job (`tf2onnx` disabled:
  `503`), and `GET /graphics/api/model-conversions/:id?game=<gameId>` reads its status, attempts,
  last error, its report as the worker sent it and, once done, its file's asset path. Both check the
  game's access like every per-game route ([studio access](../007-team/team.md)); a game needs no
  studio registration, since its id is its catalog id.
- `dataset: quickdraw-raw` reads `https://storage.googleapis.com/quickdraw_dataset/full/raw/<label>.ndjson`
  by HTTP range: for each of the `drawingsPerWord` draws, a byte offset uniform by `seed` over the
  file, the first whole line after it. Every drawing is kept, recognised or not; the report counts
  both.
- The worker scores the converted ONNX model and the source model on the same gate set, both
  polarities, so a gap is the converter's and not the recipe's.
- A job that cannot fetch, convert or score fails with the step and its error; it never completes
  with a partial report.

## The result

- The `.onnx` file arrives at the multipart `/complete` route with `ext: onnx`, stored as
  `application/octet-stream` under `<gameId>/model_convert/<jobId>`; the conversion report rides
  in `generationMeta`.
- The conversion report:

  ```jsonc
  {
    "kind": "model_convert",
    "sha256": "<hex of the .onnx>",
    "bytes": 4600000,
    "source": "hf:…@<revision>",
    "file": "quickdraw_model_int8.tflite",
    "converter": { "name": "tf2onnx", "version": "1.16.1", "opset": 13 },
    "runtime": { "name": "onnxruntime", "version": "1.x" },
    "input": { "name": "…", "shape": [1, 28, 28, 1], "type": "float32" },
    "output": { "name": "…", "shape": [1, 345], "type": "float32" },
    "labels": ["The Eiffel Tower", "…"],
    "labelsMatchCategories": true,
    "gate": {
      "dataset": "quickdraw-raw",
      "seed": 3577,
      "drawingsPerWord": 100,
      "drawings": 34500,
      "recognised": 31000,
      "recipe": "quickdraw-issue-19",
      "accuracy": {
        "inkOnDark": {
          "onnx": { "top1": 0.7612, "top5": 0.9218 },
          "source": { "top1": 0.7615, "top5": 0.922 },
          "onnxRecognised": { "top1": 0.8, "top5": 0.95 },
        },
        "darkOnLight": { "…": "the same three" },
      },
    },
    "references": [
      {
        "label": "cat",
        "keyId": "…",
        "strokes": [
          [
            [0, 4],
            [3, 9],
            [0, 15],
          ],
        ],
        "raster": "<base64 of 784 little-endian float32, ink 1.0 on 0.0, row-major>",
      },
    ],
    "durationsMs": { "fetch": 0, "convert": 0, "gate": 0 },
  }
  ```

  Accuracies are fractions of the gate set, to 4 decimals. `strokes` are the dataset's raw
  `[xs, ys, ts]` per stroke; `raster` is the recipe's output before polarity.

- The studio stores the file only with a report that decodes (`decodeConversionReport`) and names
  the file's sha256 and size; otherwise `/complete` answers `422` and stores nothing. A report is
  at most 1 MiB (`ModelConversionLimits.maxReportBytes`; 20 references take about 90 KB).
- The file downloads from the public asset route,
  `/graphics/api/assets/<gameId>/model_convert/<jobId>/latest.onnx`.

## The CLI

- `yarn studio model convert <gameId> --source <hf:repo@revision> --file <name> [--labels <name>]
  [--opset 13] [--seed <n>] [--per-word 100] [--references 20] [--wait [seconds]]` queues the job
  and prints its id; with `--wait` it waits for the result (3600 s when no seconds are given) and
  prints the gate table, and a failed job prints its step and error. `--seed` is 3577 when absent (confirmed by Webber, 2026-11-09), and both polarities are always scored.
- `yarn studio model download <gameId> <jobId> --out <dir> --prefix <p>` writes
  `<modelVersion>.onnx` and `<modelVersion>.report.json`, where `modelVersion` is `<prefix>-` plus
  the first 16 hex of the sha256 (`--prefix`, `qd345` for the guesser), after checking the file's
  sha256 against the report. It refuses a job that is not done, and writes the report as the
  worker sent it.
- Both need an operator or agent token with the game's generate permission.

## Decisions

- Conversion runs on the studio worker, never on a developer's machine, so every shipped model has
  a recorded source, converter and gate (AGENTS.md "Studio worker"; owner, 2026-11-05).
