# Visual language

The room is lit by the work: every screen takes its colour from the picture in focus.
Tokens, named rules and components live in `/DESIGN.md` and `.impeccable/design.json`; this spec states the rules
that decide behaviour.

## The room

- The work in focus decides the room's hue and chroma; lightness is fixed per token, so contrast never moves.
- The work in focus is: Make's open version, else its maker's newest picture, Library's selected item, Review's current item.
- Screens with no work in focus (Jobs, Machines, Models, Settings) stand in the neutral room (hue 250, chroma 0.03).
- The hue comes from the picture's most chromatic hue band; very dark, very light and grey pixels do not vote.
- Chroma is clamped (0.035 to 0.12), so a grey picture gives a quiet room and a vivid one never floods it.
- A soft blurred wash of the work lights the top of the room; it is the only coloured light in the interface.
- Changing the work re-lights the room over 600 ms; with reduced motion it changes at once.
- Run and review state colours never follow the room.

## Type, shape, depth

- One family, Mona Sans: titles wide (112 to 116 %) and tight, everything else at normal width.
- Controls are pills; surfaces are 18 px; the work is 22 px on stages.
- Depth is tonal (ground, surface, raised) with neutral offset shadows; nothing glows.
- Rows are separated by hairlines, not boxes.

## Accessibility

- Every page meets WCAG 2.2 AA in every room: text contrast 4.5:1 (3:1 for large), focus ring 2 px, 3:1.
- Targets are at least 44 px on touch devices (`pointer: coarse`) and 24 px with a pointer.
- Nothing scrolls sideways from 320 px; state is never told by colour alone.
- The name of a control holds the words that are seen on it, so that who works by voice presses it by what it reads.
  Each component test ends with that look at its page (`apps/studio/src/test/spokenNames.tsx`).
- The prototype's probes (`scripts/capture.mts`) measure these on every screen at 320, 390, 820, 1280 and 1440 px.

## Open

- Hovering or stepping through versions re-lights the room live (default: yes, built with the real Make).
- A light room is not offered; the studio is dark (default).
