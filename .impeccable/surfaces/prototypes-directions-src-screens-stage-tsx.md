---
version: 1
slug: "prototypes-directions-src-screens-stage-tsx"
primary_target: "prototypes/directions/src/screens/stage.tsx"
related_targets: ["prototypes/directions/src/styles/stage.css"]
---

Scope: the studio's whole authenticated shell (home, make, library, review, jobs, machines, models, settings). Mode: Operate.
Audience and job: a small team makes, reviews and hands on AI assets; the first glance answers what needs me and where I left off.
Constraints: WCAG 2.2 AA, keyboard-first, 320 px to 1440 px, reduced motion honoured; dark only (long evening sessions judging pictures).
Chosen by Webber: Ambient (round 2, option F), for its simplicity and spacing; asked to make it far less generic.

## Direction contract

THESIS: The room is lit by the work. Every screen takes its palette from the picture in focus, so the studio never looks the same twice yet always reads the same; it refuses the category default of a grey shell with one purple accent.
OWN-WORLD: Fixed-lightness OKLCH tones built from the work's own hue: a deep tinted ground, a slightly lifted surface, a luminous tint for selection and the primary pill; state colours stay fixed. Mona Sans, wide and tight for titles, normal width for work; hairlines, soft 18 px surfaces, no icon tiles, no gradients except the light the work throws.
STORY: A maker opens the studio and sees their last picture large, glowing into the room; they say what to change in one line and press once; what needs them sits quietly beside it.
FIRST VIEWPORT: Home has no page title: the current work fills the left 60 % at full height of the fold, its title set wide at 52 px beneath, versions as a thin strip; the right column carries Needs you as hairline rows; the composer pill sits under the title; the rail is slim, tinted by the room.
FORM: Ambient, kept as Webber's pick, raised with one signature move (room colour from the work, crossfading 600 ms on change) and the streaming wall's discipline (words appear on focus). seed:b5e59e6bec612277
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
