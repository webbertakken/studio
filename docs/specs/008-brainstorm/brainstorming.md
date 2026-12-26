# Brainstorming

The screen is laid out in ../004-interface-design/information-architecture.md (Brainstorm); this spec holds the
behaviour: words, pictures, speed, limits, states and the routes. Where the two differ on layout, the IA wins.

Brainstorming (`/brainstorm`, a global section of the studio) is a canvas for exploring a question.
An operator types a research query; the studio writes four directions to take it, three idea cards
per direction, and twelve pictures of possible solutions. Clicking a direction makes it the new base
query, so a brainstorm grows as a tree the operator walks. The words come from Workers AI; the
pictures come from the studio workers, so the GPUs that operators contribute do the expensive part.

The sketches are mirrored in [`docs/diagrams/agents-exploration-view.md`](../../diagrams/agents-exploration-view.md):
"Brainstorming UI 1" is the Map view and "Brainstorming UI 2" the List view.

## Vocabulary

- **Brainstorm**: one operator's tree of queries, with its pins and saved resources.
- **Query**: one node of the tree: a question, a statement, an area or a category, in one sentence.
- **Root query**: the query a brainstorm starts from.
- **Base query**: the query in the centre of the canvas; everything shown belongs to it.
- **Direction**: a child query the studio wrote for the base query. Its kind is `broaden`,
  `stepBack` or `deepen`.
- **Typed query**: a child query the operator wrote (kind `typed`).
- **Idea**: a card under a direction: a title, two or three sentences and its own picture.
- **Solution picture**: one of the twelve pictures of a base query, each a possible solution.
- **Lens**: the half of the solution pictures a picture belongs to: `wide` or `deep`.
- **Angle**: one distinct way to answer a base query in the Gallery: a name and a picture prompt.
- **Take**: one of an angle's two pictures.
- **Expansion**: writing a base query's directions, solution pictures and ideas.
- **Pin**: a kept view: a base query and the view it was shown in.
- **Saved resource**: a picture or an idea the operator kept.
- **Words**: everything a language model writes here: directions, ideas and picture prompts.

## The canvas

The section fills the studio page: a top bar, a left rail, the canvas and a right rail.

- **Top bar**: the brainstorm switcher (the operator's brainstorms, newest first, and **New**), the
  trail from the root query to the base query (each step a link; none while the base query is the
  root, which the query box already shows), the view toggle (**Map**,
  **List**, **Gallery**), the picture style, the picture model, and **Pin this view**.
- **Left rail, "Pinned views"**: one card per pin, newest first: the query's text and the titles of
  its directions. Choosing a card opens that base query in the pin's view; a card can be removed.
- **Right rail, "Saved resources"**: the saved pictures as a grid and the saved ideas as cards.
  Choosing a picture opens it large; choosing an idea shows its text and a link to its query.
- Below 1280 px the rails are drawers opened from the top bar; the canvas keeps the full width.

The address holds the view: `/brainstorm/<brainstormId>?q=<queryId>&view=list|gallery`. `view` is `list`
by default. Changing the base query adds a history entry, so Back returns to the previous one.

### Map view

The base query sits in the centre in a box with the accent border. It is a text field: changing its
text and choosing **Ask** adds a typed query under the base query and makes it the base query.

- **Directions** stand around it, in columns 220 to 360 px wide: `broaden` upper left, `stepBack` upper
  right, the two `deepen` directions lower left and lower right. Each shows its kind, its title and its query.
- **Solution pictures** stand between them in two grids of three by two: the `wide` lens above the
  base query, the `deep` lens below it.
- **Ideas**: each direction's three idea cards stand on its outer side, joined to it by lines.
- Lines join the base query to its directions and each direction to its ideas.
- Choosing a direction makes it the base query.
- The ideas above the base query can push it below the fold, so when the Map opens a base query
  that is not wholly in view, the page scrolls to centre it.

### List view

The base query stands on the left, with its solution pictures under it in two rows of six (`wide`,
then `deep`); below 640 px each lens is two rows of three, so a picture stays large
enough to read on a phone. Its directions stand on the right as rows, joined to it by lines.

- A row shows the direction's kind, title and query. Choosing it makes it the base query.
- A row opens to show its three ideas (a disclosure); every row is open by default.
- The List view is the canvas in reading order, so it is also the view a screen reader gets most
  from.

### Gallery view

The Gallery shows a base query as pictures only: many angles on it, two pictures each, and no words but each
angle's name.
It is the third view beside **Map** and **List** (`view=gallery`), and adds to them: the Map's and the List's twelve
solution pictures stay as they are, and the Gallery's pictures are its own (Webber, 2026-11-18).

- **An angle** is one distinct way to answer the base query: a name of two to four words and two picture prompts
  (Webber, 2026-11-18).
  A base query's angles differ from each other in kind, not only in look.
- **Two takes per angle**: each of the angle's two prompts painted once, side by side: two different scenes of one
  approach (Webber, 2026-11-18).
- **The slider** above the gallery picks how many angles: 16, 24 or 32, so 32, 48 or 64 pictures.
  It starts at 16 (default); its value is kept per brainstorm.
- **Opening the Gallery** writes a base query's angles the first time it is shown there, as many as the slider says,
  and queues their pictures; a base query nobody opens in the Gallery gets none.
- **Moving the slider up** writes only the missing angles (16 to 24 writes eight more); moving it down hides the
  angles past the count and keeps them, so moving it up again shows them at once.
- **Above the grid**: the base query's text on one line, and the slider.
- **Layout**: the angles in the order they were written, each angle's two takes side by side with its name under
  them; as many angles across as the canvas fits at 240 px or more each (default), so a take stays about 115 px
  wide or more; one across on a phone.
  Every take is a square from its first frame, so nothing moves as pictures land (Accessibility).
- **A take** opens the picture dialog, as on the Map, with **Save**, **Explore** and **Download**; the dialog names
  its angle. **Explore** asks the angle's name as a typed query under the base query.
- **Choosing a direction** is not offered in the Gallery; the trail and Back move between base queries as elsewhere.

#### The Gallery's words

- **`angles`**: one words call writes eight angles, each a name and two prompts, given the names written before so
  every angle differs from the others (default). The calls run one after another, and each call's takes are queued as
  it lands, so the first takes wait on one call only.
- The names written before close the prompt, numbered, as names to avoid; "Taken angles, give none like them" in the
  middle of the prompt was ignored: in production 32 angles held 8 distinct names, each four times (18 November 2026).
- A batch that repeats a taken name or names one angle twice does not read (`repeats a taken angle`, `names one angle
  twice`), so it is asked again like any unreadable answer, then of the second model; names compare in lower case,
  letters and digits only.
- The model now and then runs two angles together (`],"name":` for `]},{"name":`) or opens the next with a bracket
  (`],["name":`); the reader restores both before it decodes (`restoreRepeatedKeys`, `restoreObjectOpeners`).
- Measured on the words bench (`--galleries`, 10 Galleries of four batches, 18 November 2026): every Gallery's names
  are distinct; 31 of 40 batches read at the first attempt (the rest mostly wrote one angle), 1.4 to 4.3 s a call
  (median 2.3 s), 11.8 neurons a call, so about 47 neurons for 32 angles. The second model read 15 of 16 batches at
  3.7 to 8.5 s and 60 neurons a call. Mistral Small 3.1 (14 December 2026, 2 Galleries): every name distinct, 6 of 8
  batches read at the first attempt, 7.4 to 14.2 s a call (median 8.9 s), 38.6 neurons a call, so about 154 neurons
  for 32 angles.
- Every prompt follows the picture prompts' rules (Pictures: Prompts) and gets the picture style.
- A failed call fails its part in place with **Retry**; the other parts are unaffected.

#### The Gallery's pictures

- A take is a Brainstorming picture with the slot `gallery`; its position is its angle's times two plus its take (0 or
  1), and its direction is its angle's name. An angle is its two takes; it has no row of its own.
- Takes are queued after the shown base query's other pictures, and set aside like them when the operator moves on.
- **Limit**: the queued-pictures limit of 96 (Pictures: Limit) holds 32 angles and an expansion at once.
- **Speed** (production, `brainstorm gallery --wait`, FLUX.2 klein 4B warm on two workers, 18 November 2026): 16
  angles, first take 6.3 s, all 32 takes 33.3 s; 32 angles, first take 6.8 s, all 64 takes 60.8 s (about 1 s a take).
  The first take waits on one words call (about 2.3 s) and one picture.

### Ideas and pictures

- **An idea card** shows its picture and its title side by side, with **Save** and **Explore**,
  and its text below them at the card's full width.
- **An idea's text is never cut mid-sentence.** The card holds six lines of text, filled with as many
  whole sentences as fit, and never fewer than the first. Six lines hold the first sentence of every
  idea at the narrowest card (the Map's 220 px column at 1280 px): over 393 production ideas (17
  November 2026) the first sentence is 44 to 163 characters (median 88) and takes at most six lines
  there; a first sentence that does not fit ends with an ellipsis. The whole text is in the card's
  tooltip and in its accessible text.
- **Explore** on an idea adds a typed query under the idea's direction, made of the idea's title and first
  sentence, and makes it the base query.
- **A picture** shows its direction (two to four words) on hover and focus. Choosing it opens it
  large in a dialog with its direction and its prompt, **Save**, **Explore** and **Download**.
  **Explore** adds a typed query under the base query, made of the picture's direction, and makes
  it the base query.
- **Shuffle** on a lens writes six new solution pictures for it. The lens's pictures that are not
  saved are removed; saved ones stay in Saved resources.
- **More directions** writes four further directions for the base query. The Map shows one set of
  four at a time with a switch between sets; the List shows every set.

## Expanding a query

A query is expanded the first time it is the base query; what was written stays, so returning to a
query shows it at once. The page asks for each part on its own, and shows each as it arrives:

1. The four directions, and the two lenses of solution pictures, are asked for at the same moment.
2. Each direction's ideas are asked for as soon as the directions arrive, the four in parallel.
3. Pictures are queued as their prompts are written: solution pictures first, idea pictures after.

- Every part is asked for once: asking again for a part that exists answers what is stored.
- A part that failed says so in its place, with **Retry**; the other parts are unaffected.
- A direction that becomes the base query already has its ideas; only its directions and solution
  pictures are new.
- When the operator moves to another base query, the queued pictures of their earlier base queries
  that no worker has started are set aside (`Superseded`), so the workers serve what is on screen.
  A picture set aside shows **Make picture**, which queues it again.

## Words

The words are written by a language model on Workers AI, called by the studio Worker through its
`AI` binding (production and preview only). The studio workers run no text-only model
([language models](./models-and-profiles.md#language-models)).

- **Model**: `@cf/mistralai/mistral-small-3.1-24b-instruct`, which does not think. Measured on 14 December 2026
  with the studio's own prompts and reader (`apps/studio/scripts/brainstorm-words-bench/`): directions in 2.1 to
  3.8 s (10 of 10 valid, 15.5 neurons a call), six picture prompts in 3.3 to 5.2 s (9 of 10 valid, 19.4 neurons),
  three ideas in 3.7 to 4.9 s (4 of 5 valid, 20.4 neurons); 5 of 66 picture prompts invite lettering.
- It replaced `@cf/qwen/qwen3-30b-a3b-fp8` (0.5 to 2.3 s, 4.6 to 7.4 neurons), which Workers AI deprecated on
  20 November 2026 (error 5028). The same bench, the same day, ruled out the other current models:

  | Model                       | Valid    | Median a call | Slowest | Neurons a call |
  | --------------------------- | -------- | ------------- | ------- | -------------- |
  | Mistral Small 3.1 (chosen)  | 23 of 25 | 2.4 to 4.3 s  | 5.2 s   | 15.5 to 20.4   |
  | Gemma 4 26B, thinking off   | 24 of 25 | 5.3 to 6.8 s  | 37.9 s  | 8.3 to 10.1    |
  | Llama 4 Scout               | 25 of 25 | 3.6 to 12.1 s | 16.5 s  | 15.9 to 25.5   |
  | GLM 4.7 Flash, thinking off | 22 of 25 | 6.3 to 10.3 s | 41.3 s  | 5.9 to 11.0    |
  | Granite 4.0 Micro           | 21 of 25 | 5.2 to 8.7 s  | 10.6 s  | 2.1 to 3.4     |

  Gemma 4 and GLM 4.7 Flash think unless `chat_template_kwargs.enable_thinking` is false, and then spend every
  token on it; Granite invites lettering in 12 of 54 picture prompts.

- **Second model**: `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (1.9 to 5.1 s a call, every answer
  valid), used when the first model's answer does not read twice in a row.
- The Gallery adds a fourth call, `angles` (Gallery view).
- **Three calls**, each answering one JSON object: `directions` (four directions in the fixed order
  `broaden`, `stepBack`, `deepen`, `deepen`), `pictures` (six prompts for one lens) and `ideas`
  (three ideas for one direction, each with a picture prompt).
- A call is given the root query, the trail of titles to the base query, and the base query, so the
  words stay on the subject of the brainstorm.
- The words are in the language of the query. Picture prompts are always in English.
- An answer is read strictly: the first JSON object in the text, decoded against the call's shape.
  A closing bracket the model dropped is restored first: the model now and then writes
  `"q"]}` for `"q"}]}`, two in ten directions answers before it was restored; the shape is still
  checked as strictly.
  An answer that does not read is asked for again once, then once from the second model, then the
  part fails (`wordsUnreadable`).
- **Budget**: every call is written down before it goes out, with the most neurons it can spend, in one
  statement with the look at the budget and the rate; calls asked for at once so count each other. Its
  answer sets it right with the neurons Workers AI reports; a call that ran out of time keeps the most.
  A day's calls (UTC) may spend 9,000 neurons, under the account's free 10,000 a day. Past it, a call is refused
  (`wordsBudgetSpent`) until the next day, and the top bar says so. The free neurons are the account's, so Audition's
  "Other words" and the names of songs are counted in the same sum and stop at the same line; a song is then named by
  its description. An expansion (directions, two
  lenses, four ideas) costs about 136 neurons, so the budget is about 66 expansions a day.
- **Rate**: an operator may make 60 calls a minute; the next is refused (`wordsTooFast`).
- **Development and tests** never call Workers AI: a local studio (`MODE=development`, no `AI`
  binding) writes fixed words that name the query, and tests give the service a fake model.
- A production studio without the binding refuses a call (`wordsNotConfigured`, logged `incident`).
- Queries leave the studio for Workers AI, so the empty state says: "Leave out names and private
  details: the words are written by a hosted model."

## Pictures

Every picture is one image job on the generation queue ([generation-queue.md](./generation-queue.md))
under the game id `brainstorm`, run by the studio workers; no hosted model ever makes one.

- **Models**: the enabled registry models among `flux2-klein-4b` (FLUX.2 klein 4B, the default),
  `z-image-turbo-q4_k_m.gguf` and `flux1-schnell` (FLUX.1 schnell, which needs studio-worker 0.4.39
  for its CLIP-L and T5-XXL encoders). The top bar's picker lists them; the choice is kept per
  brainstorm. FLUX.2 klein 4B is the default because it is the fastest and stays closest to the
  prompt: a warm job takes 1.47 s from start to done on an RTX 4090 and 2.04 s on a 16 GB card,
  against 2.36 and 3.03 s for FLUX.1 schnell and 2.55 and 2.95 s for Z-Image-Turbo (one brainstorm
  each, 15 November 2026); FLUX.1 schnell strays from the prompt more often.
- **Size**: 512 by 512, WebP. 384 by 384 is a third faster warm (0.77 to 0.92 s against 1.13 to
  1.28 s on an RTX 4090); 512 is kept for how the pictures look (Webber, 2026-11-15).
- **Steps**: the model's own (four for the FLUX models).
- **Style**: a picture style is appended to every prompt: **Illustration** (the default), **Photo**,
  **Sketch** or **3D render**. The style is kept per brainstorm and applies to pictures made after
  it is chosen.
- **Prompts** name what is visible, subject first. They show nothing written (no text, letters,
  numbers, signs, labels, banners, posters, screens, logos or quoted words) and no real
  people, and the style words never name an absence (distilled models ignore negatives). Quoted words
  that slip through are dropped, with the verb that introduces them ("a sign reading 'Open'"),
  from the prompt the image model gets (`fullPromptOf`).
- **Seed**: a fresh random seed per picture.
- **Order**: a base query's solution pictures are queued before its ideas' pictures.
- **Limit**: an operator has at most 96 pictures queued (Webber, 2026-11-18), so a full Gallery (64 takes) and an
  expansion (24) fit at once; more are refused until some land. It was 48 before the Gallery.
- **Storage**: a picture is one R2 object, `brainstorm/image/<pictureId>/latest.webp`, with no
  versions and no asset meta ([asset-storage.md](./asset-storage.md)), in its own bucket bound as
  `BRAINSTORM_PICTURES` (`minis-studio-brainstorm`, `-preview`), located in western Europe beside
  the studio database and the workers. It is served to its owner
  only, through `GET /api/v1/brainstorm/pictures/:id/image`.
- **Fetching**: the page fetches a picture's file once its tile comes within 200 px of what is on
  screen, measured from the box the page scrolls in (the studio's page scrolls inside a panel, whose
  edge a margin around the window would not reach), and keeps it for the page's life; a picture
  nobody scrolls to is never fetched.
- **State**: a picture is `queued`, `running`, `done`, `failed` (with the reason) or `superseded`,
  read from its job; nothing is copied.
- **Retry**: **Make picture** on a failed or superseded picture queues its job again.
- Deleting a brainstorm deletes its pictures from R2 and cancels its queued jobs.

## Speed

A brainstorm is only usable when it answers quickly, so its budgets are part of what it is.

| Moment                                      | Budget |
| ------------------------------------------- | ------ |
| Choosing a direction to its directions      | 2 s    |
| Choosing a direction to the first picture   | 5 s    |
| ... to all twelve solution pictures         | 15 s   |
| ... to every idea's text                    | 5 s    |
| A picture: worker done to shown on the page | 1 s    |

The budgets hold with two workers online that hold the picture model warm and whose GPUs serve
nothing else. They rest on these:

- **Few round trips.** A part's route reads the query with its brainstorm in one statement, runs its
  other reads together (the claim, the tree the words are told about, the picture model and room), writes
  the words' call down under its rate and budget, writes its rows and settles its part in one batch, and
  answers from the rows it wrote. The directions wait on six D1 round trips of about 0.04 s, four of them
  before the words model is called.
  The page and the CLI read the view while the focus is being set, and show each part's answer at
  once instead of reading the view again. Every picture and queue read finds its rows through an
  index (migration 0083; `OWNED_BY`).

- **Warm models.** A picture model's registry entry sets `keepWarmSeconds` (300 for the three models
  above); a studio worker then keeps the model loaded between jobs instead of loading it per picture
  ([worker pool](./worker-pool.md#warm-models)). A worker that does not know the setting runs each
  job as before, slower but correct.
- **A short completion.** A `brainstorm` picture is stored with one R2 write to a bucket in western
  Europe, and the job's rows are written in one D1 batch. From the Amsterdam edge a 30 KB put takes
  0.10 to 0.19 s there and 0.93 to 1.26 s in the former `minis-studio-assets` (western North America); a get
  takes 0.06 to 0.12 s against 0.37 to 0.52 s (a probe Worker, 15 November 2026). Everything the
  platform stores goes to the EU jurisdiction, the studio's asset bucket included
  (Webber, 2026-11-15; [#4552](https://github.com/webbertakken/minigames/issues/4552)).
- **Short polls.** The page reads the base query's picture states every 2 s while a picture is in flight
  (the studio has no realtime channel to the page yet).
- **Warm on arrival.** Opening the Brainstorming page, or coming back to its tab, calls
  `POST /api/v1/brainstorm/warm`. When no `brainstorm` or `_warmup` job changed in the last 240 s, it
  queues two warm-up jobs of the default picture model under the game id `_warmup`, each one
  512 by 512 picture of a fixed prompt, so the workers load the model while the operator types. A
  warm-up's file is never stored: its completion marks the job done and drops the bytes. The route
  answers `{ queued }` with how many it queued; it spends no words and counts against no picture
  limit. A cold worker's first picture takes 10.8 to 11.4 s, a warm one's 0.9 to 1.4 s.

Before warm models, a 512 by 512 picture took 10 to 11 s (7 s in `sd-cli`, 4 s completing), measured
on 14 November 2026 with Z-Image-Turbo on both online workers.

Measured in production through `yarn studio brainstorm start` and `follow` with `--wait`, FLUX.2
klein 4B, two workers online (an RTX 4090 and a 16 GB card), 15 November 2026:

| Moment          | Model on disk (0.4.37) | Warm (0.4.38)  | Now            |
| --------------- | ---------------------- | -------------- | -------------- |
| Directions      | 2.2 s                  | 2.0 s          | 1.2 to 2.1 s   |
| First picture   | 11.9 s                 | 4.5 to 5.1 s   | 3.5 to 5.8 s   |
| Twelve pictures | 49.8 s                 | 20.1 to 20.8 s | 12.8 to 15.0 s |
| All 24 pictures | 93.7 s                 | 33.3 to 33.8 s | 22.4 to 27.1 s |

- Now: warm models, pictures in a Europe bucket, warm on arrival and few round trips. Every budget
  holds while both GPUs are free; when the RTX 4090 also serves other work (a local language model
  answering every few seconds), twelve pictures take 16.7 to 28.6 s.
- Before the round trips were cut, choosing a direction took 2.3 to 8.6 s, of which the route spent
  0.72 to 0.90 s before calling the words model.
- On the RTX 4090 a warm picture takes 0.92 to 1.35 s in the worker (median 0.99 s); the upload and
  completion that follow take 1.2 s, so a job takes about 2.2 s from offer to finish.
- The first picture after the warm server starts takes 10.8 s (lazy weight load and GPU pipeline
  build); the server itself is ready in 0.8 s.

## Pins and saved resources

- **Pin this view** stores the base query and the view. A base query has at most one pin; pinning it
  again moves the pin to the top with the current view.
- **Save** on a picture or an idea stores it; **Saved** on it again removes it.
- A saved picture is never removed by **Shuffle**.
- Pins and saved resources belong to their brainstorm and go with it when it is deleted.

## Access and limits

- Every studio operator may use Brainstorming (an admin, or a creator of any game); it needs no game
  role, as it belongs to no game.
- A brainstorm is private to the operator who started it: every route reads and writes the caller's
  own rows only, and another operator's id answers `404`. Its picture jobs and their files keep that promise on the
  queue's and the assets' routes ([private projects](../003-system-architecture/public-api.md#private-projects)).
- Agents use it through the studio CLI (`yarn studio brainstorm ...`,
  [agent access](./agent-access.md#commands)).
- A query is 3 to 500 characters. A brainstorm holds at most 500 queries; an operator at most 100
  brainstorms. Past a limit the route answers `409` and names the limit.

## States and errors

- **Empty**: no brainstorm yet: the base query box alone, with the placeholder "What do you want to
  explore?", three example queries and the note about the hosted model.
- **Writing**: a part being written shows placeholders of its final size (`aria-busy`), so nothing
  moves when the words arrive.
- **A picture in flight** shows a placeholder with its direction; a failed one its reason and
  **Make picture**: "Set aside when you moved on" for a superseded picture and "Not queued yet" for
  one past the limit.
- **Empty rails**: "No pinned views yet. Pin this view keeps the base query and its view
  here." and "Nothing saved yet. Save a picture or an idea to keep it here." A saved idea's link
  to its query reads "Open its direction".
- **Delete** asks first: "Delete this brainstorm with its pictures, pins and saved
  resources?"
- **No worker**: pictures queued for more than 20 s show "Waiting for a worker" once, above the
  grid.
- **Budget spent**: the top bar shows "Today's words are used up; they return at midnight UTC", and
  the canvas stays readable: stored queries, ideas and pictures still open.
- **A refusal** names itself in place: `wordsBudgetSpent`, `wordsTooFast`, `wordsUnreadable`,
  `wordsNotConfigured`, `pictureLimit`, `brainstormLimit`, `queryLimit`, `invalidQuery`.

## Accessibility

- The canvas meets WCAG 2.2 AA: text contrast of 4.5:1, focus rings on every control, and no
  information carried by colour alone (a direction's kind is a word).
- Every query, idea and picture is a button or a link, reachable by Tab in reading order: base
  query, directions with their ideas, solution pictures, then the rails.
- The Map's lines are decorative (`aria-hidden`); the tree is conveyed by headings and lists.
- Arriving words are announced politely (`aria-live="polite"`): "Four directions written".
- With `prefers-reduced-motion`, nothing animates: placeholders do not pulse and nodes do not move.
- Dialogs trap focus, close on Escape and return focus to the picture that opened them.
- **Nothing moves** (cumulative layout shift 0, Google's good being 0.1): every box holds its final
  size from its first frame, through an expansion, choosing a direction, Back and a reload.
  - A direction, an idea and a lens are fixed boxes; their placeholders are the same boxes, and a
    direction not written yet holds its three ideas' places too.
  - A picture fills its square from the start; a refused lens stands in the place of its six pictures.
  - The top bar holds the places of what it reads after it opens: the words meter, the model picker
    and the trail (one line, its own on a phone, held at the root too); the brainstorm switcher has
    one width.
  - "Waiting for a worker" stands over the canvas, not above it.
  - Measured over a full expansion with production's timings and words (Map at 1280, 1440 and
    390 px, List at 1440 and 390 px), choosing a direction, Back and a reload: before, 0.0001 to
    0.074 an expansion and 0.188 a reload on a phone; after, 0 everywhere (18 November 2026).

## Observability

- Every words call logs one `trace` (`studioBrainstorm`, "words written") with the call, the model,
  its milliseconds, its neurons and whether it read; a failure logs `degraded` with the reason.
- A refusal logs `trace` with its code; a production studio without the binding logs `incident`.
- Queued, superseded and retried pictures log `trace` with their count and model.
- A Gallery batch logs `trace` ("angles written") with the angles it now holds, whether its takes were queued, and
  its milliseconds.
- A warm-up logs `trace` with how many jobs it queued, or that the workers were warm already.
- The completion route logs how long a completion took and how long its storage took.

## Where it lives

- Worker: `apps/studio/src/modules/brainstorm/server/` (routes, repository, the words service).
- Client: `apps/studio/src/modules/brainstorm/client/`.
- Shared types and decoders: `apps/studio/src/shared/types/brainstorm.ts`; the prompts and limits:
  `apps/studio/src/shared/brainstorm/`.
- D1: the `brainstorm*` tables of `STUDIO_DB` (`apps/studio/migrations/graphics/`).
- CLI: `apps/studio/cli/commands/brainstorm.ts`.

## Non-goals

- Sharing a brainstorm with another operator, or working on one together.
- Searching the web: every word and picture is generated.
- Exporting a brainstorm.
- A picture model that is not on the studio workers.

## Decisions

- **Words from Workers AI** (Webber, 2026-11-14). A brainstorm needs words within a second or two.
  A model on the workers took 5 to 18 s a job and shares each worker's one job slot with the
  pictures; Workers AI answers in about a second, adds no processor (Cloudflare already is one) and
  no secret, and fits in the account's free daily neurons. The ban on text-only models on the
  studio workers stands.
- **Ideas are cards** (Webber, 2026-11-14): a title, two or three sentences and their own picture,
  with Save and Explore.
- **Pictures on the workers only.** Twenty-four pictures an expansion would cost real money at a
  hosted provider; on the operators' own GPUs they cost nothing.
- **Warm models over a new protocol.** Keeping the model loaded and shortening the completion keeps
  the one queue, the one dispatch and the one completion route every other tool uses. A second,
  direct channel between page and worker would be faster still, and would be a second system.
- **Small calls, asked by the page.** Three kinds of small call that each answer one JSON object are
  retried, tested and shown on their own; one long streamed answer would hold everything behind its
  slowest part.
- **Append-only tree.** Directions are added, never replaced, so a pin or a saved idea always points
  at something that exists.
- **One quantisation per model.** Each picture model is one Q8_0 (or Q5) entry that fits a 12 GB
  card. A variant per worker gains too little to need the queue to choose a model per worker: on an
  RTX 4090, warm, FLUX.2 klein 4B in BF16 takes 1.97 to 2.10 s a picture and Q4_0 0.97 to 1.08 s,
  against 1.16 to 1.21 s for Q8_0 (15 November 2026).
- **The defaults are confirmed** (Webber, 2026-11-15): the speed budgets, the words budget and rate,
  the picture styles, the limits, the sentences of the page, and access for every studio operator.
