---
name: Studio
description: A shared workshop for making, reviewing and handing on AI assets; the room is lit by the work.
colors:
  room-ground: "oklch(0.165 0.0135 250)"
  room-chrome: "oklch(0.145 0.0135 250)"
  room-surface: "oklch(0.205 0.015 250)"
  room-surface-raised: "oklch(0.25 0.016 250)"
  room-hairline: "oklch(0.29 0.012 250)"
  room-hairline-strong: "oklch(0.38 0.012 250)"
  room-text: "oklch(0.97 0.008 250)"
  room-text-quiet: "oklch(0.78 0.018 250)"
  work-light: "oklch(0.87 0.053 250)"
  work-light-hover: "oklch(0.92 0.053 250)"
  work-light-ink: "oklch(0.2 0.016 250)"
  state-running: "oklch(0.82 0.1 230)"
  state-done: "oklch(0.8 0.14 155)"
  state-waiting: "oklch(0.84 0.13 80)"
  state-failed: "oklch(0.72 0.17 28)"
  state-failed-text: "oklch(0.78 0.14 28)"
typography:
  display:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 650
    lineHeight: 1
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 116"
  headline:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 640
    lineHeight: 1.2
    letterSpacing: "-0.03em"
    fontVariation: "'wdth' 112"
  title:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 620
    lineHeight: 1.3
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 112"
  body:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
  prompt:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Mona Sans Variable, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  pill: "999px"
  stage: "22px"
  surface: "18px"
  art: "14px"
  control: "12px"
  thumb: "12px"
spacing:
  hair: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  page: "48px"
  section: "56px"
  column: "64px"
components:
  button-primary:
    backgroundColor: "{colors.work-light}"
    textColor: "{colors.work-light-ink}"
    rounded: "{rounded.pill}"
    padding: "0 24px"
    height: "42px"
  button-primary-hover:
    backgroundColor: "{colors.work-light-hover}"
    textColor: "{colors.work-light-ink}"
  button-secondary:
    textColor: "{colors.room-text}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "36px"
  chip:
    textColor: "{colors.room-text-quiet}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "34px"
  nav-link:
    textColor: "{colors.room-text-quiet}"
    rounded: "{rounded.control}"
    padding: "0 8px"
    height: "38px"
  nav-link-current:
    backgroundColor: "{colors.room-surface-raised}"
    textColor: "{colors.room-text}"
  composer:
    rounded: "26px"
    padding: "12px 12px 12px 24px"
  version-thumb:
    rounded: "{rounded.thumb}"
    size: "56px"
---

# Design System: Studio

## Overview

**Creative North Star: "The Lit Room"**

The studio is a dark room, and the work in focus is its only lamp.
Every screen takes its hue and chroma from the picture the maker is looking at, so the harbour turns the room misty
teal, the peacock turns it green and the clockmaker's bench turns it amber; the shell is never the same twice, yet
always reads the same, because only hue and chroma move while every lightness stays fixed.

Space is generous and the chrome is quiet: hairlines instead of boxes, pills instead of buttons with corners, one
slim rail, no page title where the work itself can be the title.
Type is one family, Mona Sans, set wide and tight for titles and at normal width for the work, so the voice is
confident without needing a second face.

**Key Characteristics:**
- The room colour comes from the work in focus, at fixed lightness.
- The work is the largest thing on every screen that has one.
- Hairline rows, pills and soft 18 px surfaces; no boxed dashboards.
- One family, wide for titles, normal for work.
- State colours never follow the room.

## Colors

A deep tinted ground, a lifted surface and one luminous light, all derived from the work; four state colours stand
apart.

### Primary
- **Work Light** (`work-light`): the light the work throws; the primary pill, selection, focus ring, current version
  outline and progress fill. Its ink (`work-light-ink`) is a near-black of the same hue.

### Neutral
- **Room Ground** (`room-ground`): the page; **Room Chrome** (`room-chrome`) is the rail and phone bars, one step
  darker.
- **Room Surface** and **Raised** (`room-surface`, `room-surface-raised`): panels and the current navigation item.
- **Hairline** and **Strong Hairline** (`room-hairline`, `room-hairline-strong`): row dividers and control edges.
- **Room Text** and **Quiet Text** (`room-text`, `room-text-quiet`): words; quiet text carries meta and labels.

### Tertiary
- **Running**, **Done**, **Waiting**, **Failed** (`state-*`): run and review states, always paired with a word and a
  shape (filled dot, ring, square).

### Named Rules
**The Lit Room Rule.** Hue and chroma come from the work in focus; lightness never does.
The tokens above are the neutral room (hue 250, chroma 0.03); in the build each is
`oklch(<fixed L> <chroma × factor> <work hue>)`, with the factors in `.impeccable/design.json`.
**The Fixed State Rule.** Running, done, waiting and failed keep their own hues whatever the room is lit by.
**The Quiet Room Rule.** Screens with no work in focus (jobs, machines, models, settings) stand in the neutral room.

## Typography

**Display Font:** Mona Sans Variable (with system-ui)
**Body Font:** Mona Sans Variable (with system-ui)

**Character:** One family with a width axis: wide and tight it speaks with confidence, at normal width it disappears
into the work.

### Hierarchy
- **Display** (650, 3rem, 1, width 116 %): Make's question while nothing is open; 2.125rem on phones.
- **Headline** (640, 1.875rem, 1.2, width 112 %): page titles where the page has no work as its title.
- **Title** (620, 1rem, width 112 %): section headings such as Needs you, and work titles on stages.
- **Body** (400, 0.875rem, 1.45): rows, panels and descriptions.
- **Prompt** (400, 1rem, 1.45): the composer, so writing a prompt never feels like filling a form.
- **Label** (500, 0.8125rem): meta lines, chips and counts, with tabular figures wherever numbers align.

### Named Rules
**The Width Carries Voice Rule.** Emphasis comes from width and size, never from a second family or from colour.

## Layout

Pages sit 48 px from the rail and keep 56 to 64 px between major blocks.
Make opens as one column from the left: the question, the modes, the composer (at most 820 px), four works as cards, then
Needs you beside the team's newest work.
With a work open, it is a lit stage with a vertical version strip and a floating composer centred under it (at most 820 px).
Review is one item, centred, at most 1040 px wide, with three verdict pills.
Below 1180 px the columns stack; below 760 px the rail becomes a top bar and a four-item bottom bar, and pages keep
16 px gutters with 104 px clearance above the bottom bar.

## Elevation & Depth

Depth is tonal first: ground, surface, raised.
Shadows are neutral and offset, never coloured: the work picture carries a long soft drop
(`0 40px 80px -30px` black at 70 %), composers and surfaces a faint inner top highlight.
The only coloured light is the blurred wash of the work itself at the top of the room, at 32 % opacity.

### Named Rules
**The No Glow Rule.** No coloured box-shadow or halo on any control; the room already glows.

## Shapes

Gently rounded throughout: pills for every control, 18 px for surfaces, 22 px for the stage,
14 px for picture tiles, 12 px for thumbnails and navigation items.
Edges are 1 px hairlines in white at 6 to 14 % over the tinted ground.

## Components

### Buttons
- **Shape:** pill (999px).
- **Primary:** work light with its ink; 42 px tall in the composer, with the price and wait inside the label.
- **Hover / Focus:** lightens to work-light-hover; focus is a 2 px work-light ring, 2 px offset.
- **Secondary:** white at 6 % with a 12 % hairline; **Quiet:** text only until hover.

### Chips
- **Style:** pill, white at 4 % with a 10 % hairline, quiet text; used for Picture and the model inside the composer.
- **State:** a pressed filter chip turns to room text on a room-text fill.

### Cards / Containers
- **Corner Style:** 18 px.
- **Background:** white at 3.5 % over the room, with an 8 % hairline and a 5 % inner top highlight.
- **Internal Padding:** 16 to 24 px.

### Search menu
- **Style:** a chip that opens a panel over the page (18 px, raised surface), so that nothing under it moves: a field, then the
  list it searches. `/` opens it.
- **Searching:** letters in order, first letters of words, words in any order, no accents, one slip. Letters that were meant
  take the work light. What is found only by typing stands under a heading of its own.
- **Keys:** the field keeps the focus; the arrows walk the list, Enter picks, Escape closes.
- **Phone:** the chip fills the row and says what stands open.

### Inputs / Fields
- **Style:** pill search fields; the composer is a 26 px rounded well with the prompt at 1 rem.
- **Focus:** the whole composer takes the work-light ring, 3 px offset.
- **A picture held over the page:** the composer takes a work-light edge and a lighter well.

### Audio player
- **The player at the bottom:** a room-chrome band under the page, a hairline above it and a soft upward shadow;
  the title in 600, the plan in label size, Play as a 40 px work-light disc between Previous and Next.
- **A sound effect's player:** a Play pill, then a 4 px scrubber and volume whose played part is the work light, with a 14 px room-text
  thumb; the time in label size with tabular figures.
- **States:** in a row a Play pill until played; the mute icon in room text while pressed; "Cannot play" as a failed
  state word.

### The board of Jobs
- **Runs:** blocks of 5 px corners in a neutral room tone, drawn to time; the running one takes the running colour with dark ink.
  A lent run is violet (hue 300) at the same lightness, a failed one the failed hue. A legend names the four.
- **Now:** a 2 px line in the work light; hairlines at each quarter of an hour.
- **Waiting:** a name and a 2 px line in the waiting colour. Five lines' room is kept, so the board never moves.

### Navigation
- **Style:** a 220 px rail in room chrome; 18 px line icons at 1.75 stroke, labels always visible.
- **States:** current is raised surface and 620 weight; counts are work-light pills.
- **Brand:** the wordmark set wide, its mark a 16 px circle of the work in focus.
- **Mobile:** top bar with the page title and queue pill, bottom bar of Make, Games, Library, More.

### The work in focus (signature)
The picture leads on a radial-lit stage; as a card it stands at 3:2 above its title; its versions sit as 56 px thumbnails (the
current one outlined in work light, the rest at 72 % opacity); changing the work re-lights the room over 600 ms.

## Do's and Don'ts

### Do:
- **Do** derive every room tone from the work's hue and chroma at the fixed lightness in the sidecar.
- **Do** make the work the largest element of any screen that has one.
- **Do** put the price and the wait inside the primary pill's label.
- **Do** keep state colours fixed and paired with a word and a shape.

### Don't:
- **Don't** add icon tiles, coloured glows or gradient text; the room is the colour.
- **Don't** box rows that a hairline can separate.
- **Don't** set a second typeface; use width and size.
- **Don't** pulse indicators; a static dot and a word say it.
