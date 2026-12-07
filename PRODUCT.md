# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

TypeScript 7, React and Vite for the app; Hono on Cloudflare Workers with D1, R2 and Durable Objects for the server
(Webber's standing stack preference, and the incumbent minis studio's).

## Users

- A small invited team (default: up to 10 people) who make game and product assets with AI models.
- Makers want a result from a prompt or a picture quickly, then iterate; they use it daily, often for long sessions.
- Reviewers judge what was made and decide what ships, in focused runs.
- Worker owners lend their GPU to the team and want to know it is healthy and fairly used.
- The owner (Webber) invites people, sets provider keys and monthly caps, and picks default models per role.
- Agents do the same work through the CLI, approved by a person; they never see the UI.

## Product Purpose

One shared place to make, review and hand on assets (pictures, edits, SVG, 3D, music, sound) with local and hosted
models. Success: a teammate goes from idea to a usable asset without choosing a model, a GPU or a file path, and the
team's GPUs stay busy with each other's work.

## Positioning

The team's own GPUs serve everyone through a fair queue, hosted models fill in under a hard monthly cap, and projects
plug their own tools into the same shell as connected apps. Hosted image tools cannot share your GPUs; local tools
cannot share a team.

## Operating Context

- Desktop for long making sessions; phone for checking a run, approving a worker or reviewing a short queue.
- Runs take seconds (hosted) to minutes (a cold local model); the UI shows progress, never a frozen screen.
- Minis embeds its own tools (Find the Differences editor, Glimpse pictures, doodle drawings, logic puzzles).
- Agents work alongside people through the CLI; their work appears in the same library and queues.

## Capabilities and Constraints

- Make: image (generate, iterate), edit by shape (change, remove), picture to SVG, picture to 3D, music, sound.
- Library, review queues, content sets with provenance, one job queue, worker pool, model registry and roles,
  benchmark, team and agents, connected apps, public API and SDK.
- No text-only language models; no public sign-up, tenants or billing.
- Inference never runs in the Worker. Hosted spend is capped per provider per month.
- Undecided: the product's name (a working name, "the studio", until Webber names it).

## Brand Commitments

None yet; the product is unnamed. It is a separate product from minis.gg and does not inherit minis' tavern look.

## Evidence on Hand

- The incumbent minis studio and its audit: `minigames/plans/0293-evidence/` (screens, inventory, jobs to be done).
- No customers, testimonials or metrics to cite; none may be invented.

## Product Principles

- Show what needs you now; keep everything else one step away (progressive disclosure).
- Start from the work, not the settings: the first action never needs a choice the studio can make.
- Price and time before the press: every run says what it costs and roughly how long it takes.
- Fair by default: shared machines serve everyone in turn, and say whom they served.
- Everything the UI does, an agent or a connected app can do through the same API.

## Accessibility & Inclusion

WCAG 2.2 AA on every screen, keyboard-first for making and reviewing, reduced motion honoured, usable at 320 px.
