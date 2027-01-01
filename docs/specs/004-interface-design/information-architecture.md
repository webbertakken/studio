# Information architecture

The studio answers two questions first: what needs me now, and where did I leave off.
Everything else is one step away.
Chosen by Webber in plan 0293 (minigames), round 3, "rooms lit by the work".
The prototype in `prototypes/directions` (option `f`) is the reference build.

## Navigation

- Desktop has a slim rail with labels always visible: Make, Games, Brainstorm, Audition, Library, Explore, Review (with
  its count), Jobs, Benchmarks.
- A connected app has no section of its own: its tools stand with their games, and in Apps
  ([connected apps](../006-connected-apps/connected-apps.md#in-the-shell)).
- The rail's foot holds Machines (with "n of m ready"), Settings, My reports, "Report a bug" and the profile.
- Every page can be reported with one press ([reports](../012-reports/reports.md#where-it-opens)).
- Phones have a top bar (page title, queue pill, "Report a bug") and a bottom bar: Make, Games, Library, More.
- Every page has one level-one heading at every width: its title, or on a page with its own head what stands open.
- The browser tab is named after the page (`Library · Studio`), the pages before sign-in as well.
- Brainstorm sits after Games in the rail and in More on phones (default).
- Audition sits after Brainstorm, in More on phones too; its pages follow
  [audition.md](../010-audition/audition.md) (The face).
- Library holds what the reader made, Explore what everyone made; Explore is in More on phones (default).
- Benchmarks has an entry of its own, as what runs is chosen there: Pictures, Sounds, Songs. Asked for by Webber
  (2027-01-01).
- More holds Explore, Jobs, Benchmarks, Machines, Models, Settings, My reports and the apps.
- The top of every page holds search (`/`) and the queue pill ("3 running · 5 waiting"); there is no activity strip.
- There is no project picker; a project is a filter and a destination, never the first question.

## Make

Make is the first page (`/`). Chosen by Webber (2026-12-31, "Create first") over a page led by the latest work, one led by
what landed while the maker was away, and a wall of the team's work.

- What is open lives in the address: `v` names the picture, `run` the drawing or the 3D model. Without them nothing is
  selected, whatever the maker made before. The Make entry, the wordmark and `/` always lead there.
- `/make` leads to `/` with the mode and the work its link names (default).
- An open work is its own title: the page shows none (default).

### Nothing open

- The page asks "What shall we make?" above the modes and an empty composer, in every mode, so switching modes moves
  neither the question nor the modes.
- Under Image's composer, in this order: Pick up again, then Needs you beside New from the team, then one line with what
  runs, what waits and which machines take work.
- Pick up again holds the maker's four newest works of every kind (default): a picture with its versions once, a run of the
  same song once; what is still being made says so. A card opens its work, a song or a sound its mode. Library leads to
  the rest, where a picture, a drawing and a 3D model offer Open in Make.
- Needs you holds hairline rows, each a name and a state on one line with one action, in this order: my failed pictures,
  my newest drawing and my newest 3D model when they failed (default), pieces waiting for review in one row, machines asking to join (owner), agents waiting to sign in, providers at 90 % of their cap or more (default).
- A failure says its picture's first clause and why in a few words ("Failed: the service was down"). Two or more stand
  behind one row ("2 pictures failed"), which See them opens. Chosen by Webber (2027-01-01).
- Its action is Run again; its name opens it (default).
- A failure leaves when its maker cancelled it, when a later version took its place, or after three days (default).
- New from the team holds the six newest works of the others, a burst once, each leading to Explore (default).
- A part that cannot be read stays empty; someone new sees no Pick up again.
- Edit, SVG and 3D start from a picture: the maker's works stand under the composer to choose from, twelve at most
  (default), with the Picture chip for one of their own. SVG and 3D list what they made before under that.
- Sound and Music hold the composer above their rows, newest first.

### A work open

- A work is called by the first clause of its words; Prompt opens the whole of it (default).
- A run that failed says why in a few words; What the machine said opens the error itself (default).
- A work is a picture and every picture made from it; the composer continues from the last version that landed.
- New picture leaves the work for an empty page: the focus stays in the composer. Edit offers Other
  picture, SVG New drawing and 3D New model (default).
- Mode is a segmented control: Image, Edit, SVG, 3D, Sound, Music; a mode shows only when a model can run it.
- Modes that need setup are named in one link beside the control ("Music and 3D need setup").
- The picture sits on a lit stage; versions run as a vertical strip beside it (a row on phones).
- Under the stage: the work's title, its version, model, machine, time and cost, then Favourite, Download, Send to
  review.
- The composer floats under the stage: the prompt, a Picture chip (start from a picture), the model chip (opens the
  picker), and the primary pill with price and wait.
- What is typed stays while the maker changes mode, work or page, one place for each mode. It is gone with a reload, and
  at sign-out. Asked for by Webber (2026-12-23).
- Ctrl+Enter or Cmd+Enter runs the composer; Enter is a new line.
- A picture pasted, or dropped anywhere on the page, does what the Picture chip does. Pasted words stay words, and an
  open dialog takes what is handed to it itself.
- The pill says the price, and the usual time when it is known ("free · about 90 s", [pace](../009-generation/playground.md#pace)).
- The model is chosen for the maker; the model chip discloses the picker, size, seed and role.
- A refusal (over a cap, no machine can run it) is said in the composer, with its recovery, never as a red banner.
- The studio answers which modes can run (`GET /playground/modes`): Image with a `generate` model, Edit with a
  `change` model, SVG with an enabled SVG model, Sound with a sound model or the ElevenLabs key, Music with a music
  model or the Apiframe key, 3D with an enabled mesh model; the others are listed as needing setup (default).
- The mode lives in the address (`/?mode=edit`); an unknown or unready mode shows Image (default).
- Edit: the stage shows the version in focus; dragging over it draws an ellipse, the shape; the prompt says what
  happens inside it, and a prompt that starts with "remove" or "delete" takes the thing away (default).
- An edit becomes the next version of the work; when its run lands, the page clips the frame to the shape, blends it
  onto the picture and stores the result, once (default).
- Image and Edit: when the model the run would use runs on the team's machines and declares parameters, an Options
  chip discloses them: the basic ones up front and, one disclosure further, Model settings with the advanced ones in
  their groups, each saying its default, with Make default, Reset and Back to the defaults as in Music
  (models-and-profiles.md, "Parameters"). Edit's options follow its words: a removal shows the Remove model's, any
  other edit the Change model's. A hosted model offers none (default).
- SVG: the composer turns the chosen picture, or a picture of the maker's own, into a drawing; the drawings run as
  the versions strip and the open one sits on the stage, with Download (default).
- Sound: the composer describes a sound and its length in seconds (0.5 to 30, default 2); the takes run as rows with
  the audio player, newest first, in the Playground project (default).
- Music: with an enabled music model (ACE Music V1 Flash, models-and-profiles.md, "Music model") the songs run as
  rows, newest first; the composer describes the next song, every option with a default (default):
  - A title comes first (at most 80 characters); left empty, the studio names the song in three words (Claude
    does; without an answer in time, three words of the description). Every take of a request shares the title and
    reads "<title> · take N".
  - The same call writes the prompt of the song's cover, square album art with no lettering, which the project's
    `generate` model draws (local or hosted). Each take has a cover of its own: one world, but another subject, place or
    hour, so the takes are told apart at a glance.
  - The songs are queued before their covers, since a cover takes over a minute to draw. A song never waits on its cover,
    and at most 20 seconds on its title ([Words](../008-brainstorm/brainstorming.md#words)): past that the description
    names it, and a cover that does not draw leaves a
    quiet note square.
  - A song without a picture (its own did not draw, or it is older than the drawn covers) offers Draw its picture, in
    its row and in its details in the Library and Explore; a song nobody named is named by the same call.
  - A song's row shows its cover, title, state and plan; its description is folded under Details, with its score
    when it has one.
  - The description is the prompt; Lyrics opens an editor with a palette of section tags (`[Intro]`, `[Verse]`,
    `[Pre-Chorus]`, `[Chorus]`, `[Bridge]`, `[Instrumental Break]`, `[Guitar Solo]`, `[Outro]`) that put a tag on a
    line of its own at the caret, and a count of description and lyrics against 4096 characters; Instrumental leaves
    the lyrics out.
  - Loopable makes a loop: its end runs into its start, so it repeats without a seam. The length then offers 0:30
    to 2:00 (0:30 when none of those was set), and the worker cuts the loop to the whole bars nearest it, crossfaded
    and stored as 16-bit wav (studio-worker `docs/engines/acemusic.md`, Loop).
  - Chips set the length (Auto, the plan's, or 0:30 to the model's longest) and the takes (1 to 4 songs, each with
    the next seed); the primary pill says "Make a song" or "Make N songs" with "free · about N min".
  - Options discloses the tempo, key, metre and seed (each Auto or Random while empty), the model's basic parameters
    (Write a score first), Follow a score (ABC), and, one disclosure further, Model settings: the model's advanced
    parameters in their groups (Audio: sampler, steps, guidance, seam overlap, precision, streaming, fixed windows,
    score bars; Plan, Score and Music: temperature, top k, top p, repetition penalty and penalty window), all drawn
    from its schema (models-and-profiles.md, "Parameters"). Each control is tagged "default" while it is at its
    default, shows that default as its placeholder, and says it ("Default 1"); a team default says the model's
    beside it ("Default 3, set for the team; the model's is 1") with Reset, and a value typed over the default offers
    Make default. The chip counts the options set, and "Back to the defaults" clears them.
  - While the description is empty, examples (lo-fi, synth-pop, folk, orchestral, chiptune) fill it, with lyrics for a
    sung one. "Songs are made with ACE Music on the studio's machines", ACE Music linked to https://acemusic.ai,
    closes the composer (its licence asks it where its music is made or played).
  - A song waits for a machine, then is made; it lands with Play (in the player at the bottom), Download, its plan (tempo, key, metre, length,
    language) and seed, and four quiet actions: New seed (the same song again, a new seed), Use its settings (fills
    the composer), Make a cover (when it has a score: its score, lyrics and length, the new style described) and
    Score (the ABC, with Copy and Download). A failed song says why and offers New seed.
  - The draft stays after a song is asked, its seed drawn again, so the next take is one press away.
- Music without a music model: the composer describes a song for Suno, with an Instrumental chip; songs run as rows
  with a Play pill and their state, a running song is asked for news every 5 s until it lands, and a landed song is
  kept in the studio at once (default).
- 3D is the Create workflow: a picture becomes a 3D model in stages, each one visible and adjustable (default).
  - The composer names the picture it starts from: the chosen one, a picture of the maker's own (the Picture chip), or
    the open model's own picture when no other is chosen; its primary pill reads Create, with the price and the wait ("free · about 8 min").
  - The stages are a numbered strip in the composer: Shape, Refine, Texture, each a chip that says its main setting
    ("Shape · 512", "Refine · 50 steps", "Texture · 40 000 triangles").
  - A stage chip discloses its settings, drawn from the model's parameters of that group: the basic ones up front and
    the advanced ones one disclosure further (More settings), each saying its default, with Make default and Reset as in Music.
  - Refine has a switch on the strip; off, its chip reads "Refine · off", its settings close and the wait drops.
  - The stages come from the model: a model that declares no parameter groups shows no strip, only Create.
  - The model chip discloses the picker over the enabled mesh models; the chained model is chosen for the maker.
  - A run waits for a machine ("Waiting for a machine"), then shows its picture and its stages as a list: each one
    waiting, running or done, as a word with its shape, the running one with its time; nothing pulses.
  - A run on a machine that names no stage says "Running" and its time; a failed run says why, in the stage.
  - A model's first run on a machine sets it up first, and the run says so (about 15 minutes).
  - A landed model sits in a viewer on the lit stage, 4:3: drag to orbit, the wheel or a pinch to zoom.
  - Under the viewer: Lighting (Studio, Soft, Rim), Reset view and Download; it never turns on its own.
  - With the viewer focused, the arrow keys orbit, `+` and `-` zoom and `0` resets; its help says so.
  - A viewer that cannot be loaded says so in its frame and offers "Reload the page": a deploy takes away the files of
    the build before it. One that cannot draw says why. The page around it stays, here and wherever a model is opened.
  - Under the stage: the model's name, its time, seed and settings (those that differ from the model's own), and
    Use its settings, which fills the composer with them.
  - The runs are the versions strip, newest first, each its picture with its state; the viewer loads only in 3D.

## Audio player

- Songs play in the player at the bottom, never in their row; sound effects play where they are listed (Make: Sound,
  the Library's panel, Review).
- The player at the bottom is absent until a song is played. It is pinned under every page, so a song keeps playing
  while the maker moves on: the song's description and plan (tempo, key, metre, length), Previous, Play or Pause,
  Next, a scrubber with the time played and the length, the volume, Autoplay and Close.
- A song's row has Play (Pause while it sounds) and reads in the work light while it is in the player. Play hands the
  player the landed songs in the order they are listed, starting at that song.
- Autoplay (on by default, kept for the next visit): when a song ends the next one follows; off, the song ends and
  stays. After the last song the player stops.
- Below 1180 px the scrubber takes a line of its own; below 760 px the player sits above the bottom bar, Previous and
  the volume slider give way to the phone's own buttons (the mute stays), and the page keeps clear of it.
- Media keys and the system's now-playing panel play, pause and step through the songs where the browser offers them.
- A sound effect's own player: in a row it starts as a Play pill and, once played, takes a line under the row with its
  scrubber, the time and the volume; on a stage it shows them from the start.
- One volume for the whole studio: a change in one player is heard in all, and it is kept for the next visit (default
  80 %); raising it unmutes. A device that keeps the volume to its own buttons (iOS) shows the mute alone.
- One take sounds at a time: starting a song pauses a sound effect, and the other way round.
- A take that cannot be played says "Cannot play".
- Every control is reachable by keyboard and named for what it plays ("Play Harbour song", "Position in Harbour song",
  "Volume", "Next song", "Autoplay" with its pressed state).

## Brainstorm

- Brainstorm grows a question into directions, ideas and pictures; the behaviour follows
  [brainstorming.md](../008-brainstorm/brainstorming.md)
  (Words, Pictures, Speed, Limits), carried over with its routes (`/api/v1/brainstorm`) and tables.
- `/brainstorm` lists the member's brainstorms, newest first, under a composer that starts a new one from a question.
- `/brainstorm/<id>?q=<query>&view=list|gallery` shows one base query: the trail from the root, the view control
  (Directions, Gallery), Pin, the picture style, and the base query as the page's title.
- Directions (the List view) reads the canvas in order: the twelve solution pictures (wide, then deep, with Shuffle),
  then each direction as a row (kind, title, query) that opens its three idea cards, then More directions.
- The Map view is not carried over; Directions reads the same canvas in order and suits every width (default).
- Choosing a direction makes it the base query; Back returns to the previous one.
- The composer under the title asks a typed query under the base query and makes it the base query.
- An idea card shows its picture, title and whole sentences, with Save and Explore (its title and first sentence as a
  typed query under its direction).
- Gallery shows the angles' takes side by side, with the angle count (16, 24, 32) as a segmented control.
- A picture opens in a dialog with its direction and prompt, Save, Explore and Download.
- Kept (a side column on desktop, a disclosure on phones) holds the pins and the saved pictures and ideas (default).
- Each part says its own refusal in place with Retry; the others go on.
- Arriving words are announced politely; pictures are read every 2 s while one is in flight.

## Library

- A search field (words, maker, project or model), a Kind segmented control (All, Pictures, Drawings, 3D, Songs,
  Sounds) and toggle chips (Mine, Favourites, Waiting for review, Sent to an app) that combine.
- The kind and the words live in the address (`/library?kind=model&words=fox&item=<id>`); typing rests 300 ms first.
- Tiles show the picture only; the title and maker appear on hover or focus, and always below the tile on touch.
- A waiting item carries a "Waiting" label on its tile in every state.
- Selecting a tile opens a side panel: the picture, maker, model and machine, versions, where it was sent, the prompt,
  and Use as start, Send again, Download.
- Library lists everything the reader made, newest first, 60 more near the end: Make's pictures (local and
  hosted), drawings and 3D models, songs and sounds. Everyone's work, and what apps and agents queued, is in Explore.
- A page costs what it shows: each kind is read newest first from its own index, however much the team has made.
- A run filed under the Playground shows by its maker's record, never as a run by itself (default).
- A record its maker's page has not yet brought up to its finished job shows by the job's file; an edit waits for its
  blend (default).
- What a member puts in is theirs alone: an upload is never listed, and the picture a 3D model was made from is never
  shown to anybody else.
- A 3D model shows by a picture of the model itself: the browser that first shows it (Make as it lands, else the Library
  or Explore) draws it, square and on nothing, and the studio keeps that one for the team. Until then its maker sees
  the picture it was made from and the rest of the team a quiet glyph.
- A picture shows as a tile by its small version, a WebP of at most 640 pixels a side; opening or downloading it gives
  the picture itself.
- The browser that first shows a larger picture as a tile makes its small version from what it loaded, and the studio
  keeps that one for the team. Until then, and when none can be made, the tile shows the picture itself.
- Brainstorm's pictures are private to their maker and never listed; nor are the runs that check machines and models
  (`_bench`, `_warmup`, `_verification`) (default).
- What lies in one of the [owner's projects](../003-system-architecture/public-api.md#the-owners-projects) is listed for
  the studio's owner alone.
- Each kind has a face: a picture or drawing itself, a 3D model a picture of itself, a song its cover, a
  sound a quiet glyph; a tile that is not a picture carries its kind as a word (SVG, 3D, Song, Sound) (default).
- Under a tile: its title, else its kind, and when it was made.
- A title is the first clause of its words, at most 60 characters, since a prompt can run for a page (default).
- The panel shows the asset (a picture, a 3D model in the viewer, a song or sound in the audio player), its title, Send
  to review and Download, then Made by, when, model, machine, project and the whole prompt (default).
- Opening an asset reads nothing again and keeps the pages shown.
- Mine, Favourites, Waiting for review, Sent to an app and the panel's versions and sends join with Review and
  Destinations.

## Explore

- `/explore` shows what everyone on the team made on one wall, newest first. Chosen by Webber (2026-12-22) over shelves
  by maker, a daybook of sessions and a spotlight; the sketches are in `prototypes/explore`, option `a`.
- Every work stands at its own proportions, from its stored size (square when unknown), in the shortest column; columns
  are 220 px or wider, two on a phone. Nothing moves when a picture loads or when more works join.
- A burst is one stack with its count: one maker's works of one kind whose prompts begin with the same five words, no
  more than three hours apart (default). A work without words stands alone.
- The room takes its light from the work the pointer or the focus rests on, else from the newest.
- Words show on hover and focus, and under the tile on touch: the title, the maker (You for the reader) and when.
- Filters: search, Kind, and Made by (Everyone, You, then each member); all in the address.
- The wall goes on by itself near its end; Show more is there for the keyboard and after a page that could not be read.
- A song or a sound plays from its tile in the player at the bottom, the wall's others of its kind following.
- An open work is a dialog at the wall's edge: the work, the strip of its burst, its actions and facts. The wall stays
  where it is. Newer and Older walk the wall; Escape, Close or a press on the wall closes it, and focus returns.
- Make one like this opens Make with a picture's words in the composer as a new picture (`/?like=<id>`), nothing
  run until the maker presses (default: pictures only). The address drops the work once its words are taken.

## Review

- Queues are pills with their counts; the current queue shows "n of m" and a thin progress line.
- One item at a time, large and centred, with its title, maker (or agent) and model beneath.
- Verdicts are three pills: Reject (`R`, asks for a reason), Skip (`→`), Accept (`A`); `U` undoes the last verdict.
- The last verdict is announced in a status line with its Undo.
- A verdict falls on the work in sight only: from a press until the next work is there, the keys and pills do nothing.
- A queue is a project; an asset waits in it once (sending it again answers the waiting item); Reject needs a reason
  its maker reads; the queue is chosen in the address (`/review?queue=`).
- After an accept, the status line offers "Send to <app> · <destination>" for each approved app whose destination takes
  the asset's kind (connected-apps.md, Destinations).
- "Send to review" sits beside Download on Make's stage and in the Library's panel.
- Projects read as names: the Playground (`__prototype__`) and Ad hoc (`adhoc`); any other by its id.

## Jobs, Machines, Models, Settings

- Jobs is where Webber sees in real time how busy the machines are, and every run they do. It opens by machine; List is
  the other view.
- **By machine is a board of the last hour.** Each machine has a column, drawn to time, with now at the top. A run is as tall as
  it took, so a full column is a busy machine and a gap is idle time. Chosen by Webber out of four designs (2027-01-01).
- The next five that wait stand above the columns as thin lines, the next one nearest. They belong to no column, as any
  machine that can may take them.
- A column names its machine, what it runs now (or Ready, Paused, Not sharing, Offline), and how much of the hour it was busy.
  One sentence over the board says how many machines are busy and how many runs wait.
- Columns stand by name, so none moves while it is watched. An offline machine has one only while it ran something this hour.
- Runs at the same time stand side by side. A run says its name once it is tall enough, and then its details; the
  pointer shows both of any. A failed run is a thin line where it failed, as the queue keeps no start of it.
- What a machine [lends](../009-generation/worker-pool.md#lent-runs) has a colour of its own. Only the studio's owner
  reads its name and repository; to everybody else it is a "Lent run". Nobody can press anything on one.
- The board has no filter, as it shows every run. An address with a filter opens the list.
- The list holds every run there is, newest first, filtered by state (a segmented control with counts) and by project; details
  (ids, memory, attempts) expand.
- Every count is of the whole queue, never of what is shown: All, and each state. The filter and the view are in the
  address.
- Older jobs join by themselves near the end, a hundred at a time; Show more is there for the keyboard and after a read
  that failed. Asked for by Webber in the place of pages (2027-01-01). The newest hundred are read again on every beat; a
  job that something happened to moves to the front, and none shows twice.
- Jobs has no Mine filter (default).
- Another member's private run ([private projects](../003-system-architecture/public-api.md#private-projects)) shows
  only while a machine is busy with it or about to be, as "Private run", with nothing to press. The board keeps it for the
  hour, as a gap there would say that its machine was idle.
- A failed run names its reason, a known one in a few words with the error itself under Details, and its recovery as a button ("Run again"); a waiting run offers Cancel; both in the list.
- Resolved failures stay hidden until the "Show resolved failures" switch is on, which opens Failed with them among the
  rest; each then says who resolved it, when and why.
- Machines opens on one sentence ("Two of four machines are taking work"), then pending joins, then one card per
  machine with what it does now, its GPU, warm models, runs today and whom it served today.
- Models lists each role with its default model, price and speed; other models are disclosed per role.
- Settings holds Team, Keys and caps (spend against each cap), Agents, Machines, Models and Apps, joined by one row of
  links: Team and apps (`/settings`), Keys and caps (`/settings/keys`), Agents (`/agents`), Models, Machines.
- Agents lists the sign-ins waiting by their code (the CLI links to `/agents?code=`, shown first), each with the name it
  gave itself, when and from which town and country it was asked, then the signed-in agents with Revoke.
- Only the sign-in whose code the member brought, by the link or in the code field, has Let it in and Turn away, and it
  says that it will act as them; a code in the address decides nothing by itself.
- Once the linked code stops waiting, Agents says what became of it: let in, turned away, expired or unknown; only
  the last two ask for the sign-in again.
- Machines asking to join are let in or turned away (with a reason their owner sees) by the owner, who compares the
  code in the row with the one on that computer ([which computer asks](../009-generation/worker-pool.md)); the owner pauses a
  machine with an optional reason and resumes it.
- The owner says on a machine's card whom it belongs to: nobody, until a member is chosen. It says whose
  the machine is and changes no job's place ([shared machines](../009-generation/worker-pool.md)).
- Below that the owner says which other machine it may lend its processor to: none, until one is chosen
  ([worker-pool.md](../009-generation/worker-pool.md#lending)).
- The owner removes a machine that is offline and holds no job (Webber, 23 December 2026). Remove asks once, in the
  card, and says that the machine leaves the studio and asks to join again if it comes back (default).

## States

- Every run state reads as a word with a shape: Running (filled dot), Waiting (ring), Landed and Done (filled dot),
  Failed and Refused (square), each with its reason where it has one.
- A run on its stage says "Waiting for a machine" and how many runs wait, never a place in line; or "On a machine", for how
  long and how long it usually takes. One that a provider makes says "Making it".
- A failed run offers Run again on its stage: one of a team machine runs as it was asked, one of a provider is asked anew
  and says its price. A provider's edit offers none, as its shape has to be drawn anew (default).
- Lists that can be empty teach the next step in one sentence with one action (default).

### What a press does

- A press asks the studio once. While that is on its way another press asks for nothing more, and a held key counts as
  one press.
- A press that fails says so in words where it was made: in its row, its form or its dialog. On Brainstorm's canvas,
  where a press can stand far from the top, a toast says it.
- Sign out that fails keeps the page and says that the reader is still signed in.
- Copy turns into "Copied"; when the browser refuses, it says to select the words and copy them by hand.
- Whoever moves by keyboard keeps their place after a press; after a press with a pointer nothing moves.
  - A button that is off while its press is on its way has the focus again after it, so Enter tries again.
  - What leaves the page hands the focus to what stands there now: the next row, else the one before, else the words that
    took its place. Never to a control: a second Enter must not press what nobody chose.
  - Newer, Older, Previous song and Next song keep it where there is nothing further that way, and do nothing.
  - A link to another page hands it to the heading of that page, so a screen reader says where the reader is.

### When the studio cannot be reached

- A page that cannot be read again keeps what it shows, and what was typed in it. A note says that it may be out of
  date for as long as that is so.
- It reads itself again every five seconds while its tab is in view, and at once when the tab comes back into view or
  the machine back online.
- A page that never opened says "The studio could not be reached.", stands still while that is so and opens by itself
  once the studio answers. "Try again" does so at once.
- One that fails though the studio answers says "This page could not be shown." and is tried every minute.
- Both offer "Report a bug".
- Who is signed in is asked before the first page only. Every later page opens at once, and the question goes out
  behind it when the last answer is older than 30 seconds.
- A page whose reader is no longer signed in gives way to sign-in, never to a note.

## Sign in

- Signed out, every page shows sign-in in the neutral room: the wordmark, one sentence, a "Continue with Google" pill
  when Google is configured, and an e-mail field with "Email me a link" when mail is.
- Asking for a link says "If this address may sign in, a link is on its way. It works for 10 minutes." whatever the
  address; a link that expired or was used says so and offers the field again (default).
- A refusal reads "This Google account is not invited to this studio. Ask the owner for an invite." with
  "Use another account" (default).
- An invite link greets with "<inviter> invited <e-mail>", the Google pill and "Email me a link" for that e-mail; a used, revoked or expired invite says
  which, and to ask the owner for a new one.
- Under `vite dev` a quiet second form, "Sign in for development", takes an e-mail; it never exists in a build.

## Team (in Settings)

- Members are hairline rows: name, e-mail, role; the owner changes a role in place and removes with a confirmation.
- Refusals (the last owner) are said in the row, with what to do instead.
- Invites: an e-mail field, a role, and an "Invite" pill; each open invite is a row with its expiry and Revoke.
- A new invite's link is shown once, with Copy link, since only its hash is kept.
- Members read the team; only the owner sees the controls.

## Before the modules

- Until a module ships its screens, its navigation entry is absent (architecture: modules).
