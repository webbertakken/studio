# Picture benchmark

A **picture benchmark** has picture models do the same work and shows side by side what each made of it, so that who
does that work in the studio is chosen by eye and on evidence.
Its runner stands outside this repository, as its cases are private matter; the studio keeps and shows what it found.

## Words

- A **mode** is the work: `removal`, `edit` or `generate`. Each belongs to a model role: Remove, Change, Generate.
- A **case** is one piece of that work. To remove or change it has an **original** and one to three **boxes**, each with
  what a model is told and what should be seen afterwards. To generate it has a **prompt**, and who wrote it.
- A **version** (`v1`) freezes its cases. Results of two versions are never compared; the page shows the newest one.
- A **result** is one model on one case: its pictures, its measures, its price and its time, or why there is none.
- A result of a change has up to three pictures: **raw**, all that the model returned; the **composite**, what would
  ship, with the changes in the boxes laid on the untouched original; and **colour-matched**, the same with its colours
  fitted to the original.
- A **recommendation** names one model for a mode, and why. The **model at work** is the default of the mode's role
  ([models](./playground.md#running-a-role)). The two may differ.

## What passes

- Whether a result is good is the owner's word, else the agent's, else that of the **checks**.
- The checks of a change: each box holds its change, and the picture around it stayed in its place (at most 20 % moved).
  What changed outside the boxes never ships, so it is shown and decides nothing.
- The checks of a generated picture: 13 % of it is edges, 20 things to see where they were counted, 768 pixels on its
  shorter side, and no faults.
- A run without a picture counts against its model.
- These rules stand in `shared/pictureBenchmark/standing.ts` alone; what a runner says of passing is not taken.

## What is brought in

- `yarn studio benchmark push <folder>`: `pictures.json`, whose shape is `benchPush` in
  `shared/pictureBenchmark/pictureBenchmark.ts`, and `pictures/`, each WebP named by its bytes.
- It may hold any part: one result as it lands, or all. Each row takes the place of the one with its name, and nothing
  is ever removed by it.
- Pictures go first, the missing ones alone. Rows that lean on a case, a model or a picture that is not there are refused
  whole.
- An older run never takes the place of a newer one. What the owner said belongs to the run it was said of, and goes when
  a newer one comes.
- A model whose licence is for research only is never recommended.
- Only the owner's agents bring anything in, and none of it is the owner's word.

## Its jobs

- A runner has the studio's own machines work through the queue, as jobs of the private project `_bench`
  (`POST /generation/jobs/create`), and reads each picture with its job (`GET /generation/jobs/:id/file`).
- A job that changes a picture names its original as `/generation/picture-benchmark/inputs/<job>/<file>`, which opens it
  without a credential while that very job waits or is at work, and never otherwise.

## The owner's word

- Good or not good, and a note of at most 500 characters, on one result. Only the owner says it, in person: an agent of
  the owner is refused.
- It is said of the run that was looked at. When it ran again meanwhile, it is refused and the new picture is shown.

## Who reads it

- A member reads how each model stands, and which is recommended.
- The cases, their pictures and the reasoning of a recommendation, which names cases, are the owner's and their agents'.
- A connected app that runs the studio's models reads their names, the work each takes and whether it may ship
  (`GET /generation/picture-benchmark/models`, scope `jobs:read`), and nothing of how they stand.
- `yarn studio benchmark standings --mode <removal|edit|generate>` tells an agent how the models stand.
- The rows are in D1 (`pictureBench*`), the pictures under `_picture-benchmark/`, which no public route reads.

## The page

- `/benchmarks` opens on Pictures, beside Sounds and Songs ([the judges](./audio-judges.md#benchmark)).
- Two models stand side by side: the one at work and the recommended one, or else the one that passed most. The reader
  chooses any two, from a list by name that says how each did.
- For each it says how many were good, what one that passes costs, its time, and whether it is at work, recommended or
  for research only. All numbers and the reasoning open with a press.
- The owner gives the work to either with one press, where the studio can run it ("Let it remove things").
- Each case is a row: the original, or the prompt, and what both models made of it.
  - One press zooms all three to the same spot, twice and then four times.
  - Raw, Composite and Colour-matched choose the picture; a cell without that one shows the nearest and names it.
  - Boxes shows and hides the boxes. Flicker lays the original over the results twice a second; with reduced motion it
    lies there until it is pressed again.
  - Under a picture stand what the agent thought of it and why, or else the checks. Its checks open at the first one that failed, each with the pictures
    zoomed to its box and a picture of what differs; the arrow keys walk them.
  - Good and Not good are one press each, and a second press takes the word back. What is pressed
    is all that is said of the owner's own word. A note opens with a press. What could
    not be kept says why, and what was typed stays.
- The address names the mode, the two models and a case (`?bench=edit&ref=…&other=…&case=…`).
- Cases are added as the page is scrolled, and the page reads itself again every half minute while it is looked at.
- On a phone the pictures of a case stand under each other, and the two models stay in sight.
