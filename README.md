# Studio

A shared workshop for making, reviewing and handing on AI assets; see [PRODUCT.md](PRODUCT.md) and [docs](docs/README.md).

## Work on it

- `mise install`, then `yarn install`.
- `cp apps/studio/.dev.vars.example apps/studio/.dev.vars`, then `yarn workspace @studio/app db:migrate:local`.
- `yarn dev` serves the app and the Worker at http://127.0.0.1:5400; sign in for development as `owner@studio.test`.
- Before every commit: `yarn format:check`, `yarn lint`, `yarn typecheck`, `yarn test`.
- `yarn e2e <spec>` verifies one change; the whole suite runs once before a release, never in CI or before a merge.
- `yarn build && yarn scan:build` proves nothing local ships.
- `yarn studio help`: the CLI for agents and people: `--studio <url>` or `STUDIO_URL` (default https://studio.takken.io);
  `yarn studio auth login` stores its agent token in `~/.secrets/studio-agent-token`.
- `yarn workspace @studio/app fake-worker`: a protocol-only worker proves registration, a job and its asset locally.

## Deploy

- Production is the Worker `takken-studio` at https://studio.takken.io (custom domain), D1 `studio` and R2
  `studio-assets`, both in western Europe.
- From a machine with the Cloudflare token: `yarn build`, then in `apps/studio`
  `wrangler d1 migrations apply STUDIO_DB --remote` and `wrangler deploy` (the build points wrangler at its output).
- Secrets live on the Worker (`wrangler secret put`): `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
