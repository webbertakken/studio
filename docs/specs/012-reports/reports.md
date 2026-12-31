# Reports

What somebody in the team says is wrong with the studio or could be better, and what they hear back.
The studio takes a report and shows what became of it; [Reflex](https://github.com/webbertakken/reflex) keeps it, gives
it to an agent and answers it. Reflex's own contract is
[its spec of reports](https://github.com/webbertakken/reflex/blob/main/docs/specs/016-reports/reports.md).

## Words

- A **report** is a **bug** ("What went wrong?") or an **idea** ("What could be better?"). One form takes both.
- Its **reporter** is the member who is signed in; an agent reports by the name of its person, and the report says so.
- An **answer** is what its makers write back, with a picture of how it looks now where that says more.
- **What goes along** is what the page adds by itself.

## Where it opens

- Every page has "Report a bug", one press away: at the foot of the rail, and on a phone in the top bar of the page.
- It is a part of the bar or the head it stands in, so it never lies over anything.
- A dialog covers the rail, so each dialog has the button in its own head. The dialog stays open under the form.
- A page that could not be shown and a page that is not there have it as well: the form lies outside the router.
- "Suggest an improvement" is the same form with the other kind chosen; My reports offers both.
- Sign-in and an invite have none: nobody is signed in there, and a stranger writes nothing
  ([architecture](../003-system-architecture/architecture.md#what-a-stranger-may-write)) (default).
- A page inside a connected app's frame is reported as a page of the studio; its picture leaves the frame blank.

## The form

- Title (200 characters), details (5,000, optional), the picture, and what goes along, folded in until it is opened.
- Under the details it asks to leave out personal information, and says that all of it is sent.
- What was written stays when the form is closed, until it is sent. A report without a title asks for one.
- Sending waits for a picture that is still being taken. A form that is closed meanwhile sends nothing.
- The keys of the page behind it rest while it is open.

### The picture

- Each report starts with a picture of the page as its reporter sees it, without the form; a switch turns that off, and
  the device remembers it.
- It can be taken again, removed, or replaced by a PNG, JPEG or WebP that is chosen, pasted or dropped.
- It is shown before it is sent, small and as large as the form. It goes out at 1,600 px and 1 MB at most.
- It is drawn in short slices, so typing never waits for it.
- A 3D model draws itself once more for it, as a browser keeps no picture of what it has shown.

### What goes along

- The page by its address, the tab, the dialog that is open by what it is, and the game by its random id.
- The moment, the jobs, machines, models, runs, songs and assets that stand on the screen, by their ids: an element that
  shows one says so (`inView`).
- The release of the page, the browser, the viewport, orientation, pointer, language, connection, and whether it is a
  tab or an installed app.
- The last 20 errors: what nobody caught, what the page logged as wrong, and each call to the studio that was refused, with
  its status.
- The server adds the reporter's name, id and role.
- All of it can be read in the form, and is sent as it stood there.

### What never goes along

- No key, token, cookie or e-mail address, and nothing that was typed in another place: of a search only its name is told,
  and of a dialog never its heading, which can be a prompt.
- A game's name stands in no row and no log ([audition](../010-audition/audition.md#who-may-open-a-game)). The
  picture shows what its reporter may see; a report is read by the studio's owner, who may open every game.

## On its way

- The page puts a report down on the device first, and takes it away once the studio has it. Without a connection it waits
  there and goes out by itself, after a reload as well, for the member who wrote it alone.
- The studio writes it to D1 before it answers, and hands it to Reflex right after.
- What Reflex does not take is tried again by the clock: after 1, 5, 15 and 60 minutes, then every 6 hours, or when Reflex
  says. It leaves D1 once Reflex has it, and never before.
- Its id is made where it is written, so one that is sent twice is there once.
- A report that Reflex refuses for what it is stays in D1, and the log has an incident.
- At most 40 of one member wait in D1 (default); the next is a `429`, and waits on the device.

## My reports

- Each report with how it stands: Saved (the studio has it, Reflex not yet), Received, Being looked at, Fixed or Built, Will
  not be done, Open again.
- Opened, it tells what happened from the first to the last: what was reported, each answer, the stars.
- An answer that was not read yet opens by itself.
- "My reports" carries the number of answers that were not read yet, and More on a phone a mark. The number is asked for as
  the studio opens, as its tab comes back into view, and every five minutes.
- When Reflex cannot be reached the page says so, and shows what waits in the studio.

### The stars

- One press gives an answer one to five stars, and it can be changed.
- Below four the page asks what is still missing. One or two with words open the report again.

### Points

- A bug that is fixed and an idea that is built earn one to three points, as their makers say: a bronze, silver or gold medal.
- The sum climbs one ladder: Contributor 1, Sharp Eye 5, Trusted Voice 10, Helping Hand 25, Quality Keeper 50, Path Finder 100,
  Guiding Light 250, Co-creator 500. Only the next step is shown.

## Reflex

- `REFLEX_PROJECT` is the address of the studio's project there, and the secret `REFLEX_SITE_KEY` the key of its sites.
  Only the Worker holds it, and names the reporter by the session, so nobody reads or rates the reports of another.
- Without both a report waits in D1. Development has neither, so it tells Reflex of nothing.
- `yarn workspace @studio/app fake-reflex` plays Reflex on this machine, with the two settings in `.dev.vars.example`.

### Its version

- An answer waits at Reflex until its version came out, so the studio tells which one it runs: by the clock, once for each.
- The version is the first seven letters of the commit, in the Worker and in the page's HTML (`studio-release`).
  Whoever answers names it so: `reflex done <project>/reports/12 596d974 --tell "…"`.

## By the command line

- `yarn studio reports send "<title>"` with `--idea`, `--details`, `--page`, `--error` and `--picture`.
- `yarn studio reports list`, `show <number>`, `rate <number> <stars> --words`, `picture <number> --to <file>`.
- What an agent reads stays new for its person.
