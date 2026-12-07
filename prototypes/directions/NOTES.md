# Direction prototypes (plan 0293, phase 3)

Throwaway Vite + React prototype of the studio shell and eight screens in four directions.
Run `yarn install`, `yarn seed-art` (copies minis game art), `yarn dev` (port 5300), then `#/<a|b|c|d>/<screen>`.
`node scripts/capture.mts <round> [abcd]` captures and probes; `ALL_VIEWPORTS=1` adds 1280, 820, 320 and forced colours.
Seed data is synthetic: nouns, models and providers are the minis studio's; people, prices and counts are invented.

## The roll

- Seed reference `seed:b5e59e6bec612277`, mode Operate, code-led (Operate surfaces are always code-led).
- Grounded list, by resonance: 1 community risograph print room, 2 film-lab contact sheet with grease-pencil selects,
  3 workshop shadow board, 4 kitchen ticket rail, 5 animation dope sheet, 6 museum registrar and wall labels,
  7 Braun product system.
- Assigned: 6, the registrar. Pick: 1, the print room.
- Challengers: gate board (competitive on clarity, fused into option C); streaming wall, zoo map, Emigre bitmap,
  star atlas and split-flap declined (split-flap duplicates the gate board).
- Kept from the declined, still to build into the chosen option: metadata revealed on focus (streaming wall), a 1:1
  pixel toggle on the canvas (Emigre), one fixed size ramp for importance (star atlas).
- Standing exit: D, the category standard (Linear-like), offered and never recommended.

## Options

- **A Registrar**: gallery-green rail, neutral dark floor for judging pictures, catalogue-buff wall labels on every
  asset (number, title, maker, model on machine, where it was sent); buff is also the primary action.
- **B Print room**: paper ground, federal-blue top bar, one riso ink per teammate; machines read as a booking sheet
  inked by whom they served (home, jobs, machines, make).
- **C Departures**: night-navy board, condensed tabular type, command line on every page; runs rank with changes
  held in amber until seen; home opens on a tally and the board.
- **D Standard**: the category canon played straight: neutral dark, violet accent, Inter, cards.

## Critique summary (rounds r1 to final)

- Probes (contrast on the real background, 12 px floor, 44 px touch and 24 px pointer targets, covered targets,
  clipped text, horizontal scroll, off-screen targets measured against the configured width) are clean on all 160
  pages: 4 options × 8 screens × 1440, 1280, 820, 390, 320.
- Fixed S4/S3: phone needs-rows squeezing text to one word a line; C's two prompts on Make; C board without a
  recovery action; mixed-dimension single-select filters; grey share bars; verdict bar off-screen at 320; tablet
  overflow on review, settings and B's top bar; target sizes keyed to width instead of `pointer: coarse`; B's focus
  ring at 1.99:1 on the blue bar (now 8.64:1); seed titles contradicting their pictures.
- The h-scroll probe was blind under mobile emulation (the layout viewport widens to the content); proven by
  re-injecting the verdict-bar defect, then fixed.
- S2 for Webber: B is light-only (a riso-on-black dark variant is possible); B's booking sheet shows blank lanes in
  forced colours (words on Machines carry it); C hides model and machine columns below 1180 px.
- S1 kept: B repeats the page title under an active tab; empty space under the filmstrip on Make.

## Gaps against the process

- References were captured after the first look, not before; Midjourney's page sits behind a bot wall.
- The adversarial pass ran in the same session: save-tokens mode allows no fresh reviewer session.
- The impeccable decision page was not used: Spinner asks through `question` fences.

## Round 2 (Webber: "A and D are the best, but they're both still very generic. We need something actually stylish with great design")

- Gap named: A and D boxed everything, set one small type size, and showed marketing tiles with baked-in titles.
- References chosen before designing: Krea (app), Raycast, Cosmos, Teenage Engineering (`scripts/refs.mts`).
- Content: 56 real studio outputs from R2, read-only (`scripts/seed-work.sh`, keys in `scripts/work-keys.txt`).
- Shared stage layout (E to H): the current thread as a hero with versions and a composer; needs as hairline rows;
  team work as picture tiles whose words appear on hover or focus (kept from the streaming wall).
- **E Lightbox**: darkroom black, Geist; safelight red only for marks; grease-pencil circles on accepted work,
  crosses on rejected; frame numbers in Geist Mono.
- **F Ambient**: Figtree, soft 16 px surfaces, white pills; a blurred glow of the current work behind the shell;
  coloured tiles per section in the rail.
- **G Gallery**: A elevated: green walls, works on a cream mat, museum labels with Instrument Serif italic titles,
  brass primary, serif page and section titles.
- **H Graphite**: Geist with Hanken Grotesk light numerals; hairline module grid, signal orange.
- Fixed in critique: composer crammed into 140 px; E's red as both primary and danger (primary is now paper);
  heavy grease marks; F's translucent phone bar showing content through; hero buttons under 44 px on touch.
- Probe taught: opacity-hidden hover captions and intentional ellipsis are not contrast or clipping failures.
- Open (S2): Make and Review keep round 1's structure in the new skins; G's mat doubles the white of sticker art.

## Round 3 (Webber: "I like B the best for its simplicity and spacing, but all 4 designs are too generic for me. please use impeccable to make it much much better")

- Read B as Ambient (F), the second option shown; the surface brief records the direction contract (impeccable).
- Signature: the room is lit by the work. `src/room.ts` samples the picture in focus, finds its dominant OKLCH hue
  and chroma, and the shell derives every tone at fixed lightness, so contrast holds; registered custom properties
  crossfade the room in 600 ms (none under reduced motion).
- Mona Sans: titles wide (112 to 116 %) and tight; work text at normal width. No icon tiles, no glow shadows.
- New compositions: home without a page title (the work is the title, needs beside it, team and machines below);
  Make as a lit stage with a vertical version strip and a floating composer; Review as one large item and three
  verdict pills.
- Impeccable detector: glow shadow, first-viewport column overflow and a pulsing dot found and fixed; now clean.
- Finish review ran in-thread (save-tokens mode allows no fresh reviewer): ship at prototype scope; ceiling: live
  re-lighting on version hover is not built.
- Probes taught to read OKLCH through a canvas and to wait for the room; clean on 40 pages at five widths.
- DESIGN.md is owed by impeccable's documenter once Webber approves the direction.
