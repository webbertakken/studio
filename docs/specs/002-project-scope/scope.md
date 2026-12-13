# Scope

## In scope

- **Make**: image generate and iterate, edit by shape (change, remove), picture to SVG, picture to 3D,
  music and sound effects.
- **Library**: everything made, by anyone on the team, searchable, with favourites and versions.
- **Review**: generic review queues (accept, reject with a reason, undo) for any kind of output.
- **Content sets**: a generic lifecycle for authored content with provenance and credit lines; the core holds the
  lifecycle (status, provenance, credit lines), and each app stores its sets beside their payloads.
- **Brainstorming**: a canvas that grows a question into directions, ideas and pictures; words from Workers AI,
  pictures from the queue.
- **Jobs**: one queue for all model work, local or hosted, with states and reasons.
- **Workers**: owners join machines, share them with the team, pause or remove them.
- **Models**: a registry of local and hosted models, model roles with a default per role, a benchmark.
- **Team**: invites, roles (owner, member), agents approved by a person, connected apps approved by the owner.
- **Connected apps**: a manifest, menu entries embedded in the shell, session handoff, asset destinations.
- **Public API and SDK**: everything the UI does, an agent or connected app can do by token.

## Out of scope

- Multi-tenancy, billing, public sign-up, per-seat plans.
- Text-only language models as queue jobs (Brainstorming's words come from Workers AI, not the queue).
- Game rules of any project (minis keeps its own in its connected app).

## Constraints

- Cloudflare Workers, D1, R2, Durable Objects; no Node.js on the server.
- Inference never runs in the Worker; it runs on studio workers or at hosted providers.
- Hosted spend is capped per provider per month; a call over the cap is refused, never queued.
- Every screen works on a phone (390 px) and meets WCAG 2.2 AA.
- TypeScript 7, React, Vite, Hono; oxlint (type-aware), oxfmt, vitest, Playwright.

## Migration from minis studio

- The generic modules move from `minigames/apps/studio` and keep their data.
- The data moves row for row (`apps/studio/scripts/split-from-minis.ts`): the queue, workers, registry, roles,
  hosted calls, Brainstorming, Playground, favourites, agent tokens and the last 7 days of worker logs. The game
  tools' tables, music, sound effects, music prompts and the audit log stay in minis.
- A dry run loads a local copy with every migration and checks each moved row is there and no foreign key breaks;
  the run against production checks the same, and a minis uid moves as the member id `--member old=new` names.
- FTD editor, Glimpse pictures, doodle drawings, logic puzzles and game settings become the minis connected app.
- `studio.minis.gg` is the minis app's address (decided at cutover, 2026-12-13); it forwards the worker wire to the
  studio until every worker has moved.
