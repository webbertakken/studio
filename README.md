# Studio

A shared workshop for making, reviewing and handing on AI assets; see [PRODUCT.md](PRODUCT.md) and [docs](docs/README.md).

## Work on it

- `mise install`, then `yarn install`.
- `cp apps/studio/.dev.vars.example apps/studio/.dev.vars`, then `yarn workspace @studio/app db:migrate:local`.
- `yarn dev` serves the app and the Worker at http://127.0.0.1:5400; sign in for development as `owner@studio.test`.
- Every push runs `yarn format:check`, `yarn lint`, `yarn typecheck` and the tests that its changes reach
  ([pre-push.ts](apps/studio/scripts/pre-push.ts)); CI runs all of `yarn test`, and nothing merges before it passes.
- `yarn e2e <spec>` verifies one change; the whole suite runs once before a release, never in CI or before a merge.
  Its project `iphone` runs in Safari's engine: `yarn workspace @studio/app playwright install webkit` once.
- `yarn build && yarn scan:build` proves nothing local ships.
- `yarn studio help`: the CLI for agents and people: `--studio <url>` or `STUDIO_URL` (default https://studio.takken.io);
  `yarn studio auth login` stores its agent token in `~/.secrets/studio-agent-token`,
  or in the file that `STUDIO_TOKEN_FILE` names.
- `yarn workspace @studio/app fake-worker`: a protocol-only worker proves registration, a job and its asset locally.
- `yarn workspace @studio/app fake-casting`: the same worker makes and hears a whole casting of sounds locally, or of songs
  with `music`.
- `yarn workspace @studio/app fake-reflex`: a Reflex in memory takes and answers reports locally; `e2e/reports.spec.ts`
  needs it, and skips without.
- `e2e/connected-app.spec.ts` proves a locally attached app (its frame, server token, delivery); it runs with
  `E2E_BASE_URL=http://localhost:5400`, `STUDIO_E2E_APP_ORIGIN` and `STUDIO_E2E_APP_SECRET`, else it skips.

## Deploy

- Production is the Worker `takken-studio` at https://studio.takken.io (custom domain), D1 `studio` and R2
  `studio-assets`, both in western Europe.
- Every merge to `main` deploys by itself once its checks pass: the `deploy` job in [ci.yml](.github/workflows/ci.yml).
  The repository variable `STUDIO_DEPLOY` switches it on (`true`) or off; the environment `production` holds its token.
- By hand, from a machine with the Cloudflare token: `yarn build && yarn scan:build`, then `yarn workspace @studio/app db:migrate`
  and `yarn workspace @studio/app deploy`, which uploads that build as `apps/studio/cloudflare.config.ts` describes it.
- Secrets live on the Worker (`cf workers secrets update <name> --worker takken-studio`): `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
  `RUNA_WEBHOOK_SECRET`, `REFLEX_SITE_KEY`.

## Licence

[MIT](LICENSE).
