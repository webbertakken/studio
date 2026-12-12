/**
 * Music prompt routes (docs/specs/015-studio/music-and-sfx.md, "Music prompts"). They call no
 * provider, so they answer without `APIFRAME_API_KEY`.
 *
 * GET    /prompts?project=<id>    a project's prompts
 * POST   /prompts                 create one
 * PATCH  /prompts/:id             edit, from the revision the editor started at
 * POST   /prompts/:id/status      set its status
 * GET    /prompts/:id/revisions   every revision, newest first
 * DELETE /prompts/:id             delete it with its revisions
 */

import { Hono, type Context } from 'hono'
import type { StudioAuthContext } from '../../../../../server/auth'
import { foundRow, type FoundRow } from '../../../../../server/shared/foundRow'
import { Codec, decodedBody } from '../../../../../shared/kernel'
import {
  MUSIC_PROMPT_STATUSES,
  checkMusicPromptDraft,
  isMusicPromptStatus,
  type MusicPrompt,
} from '../../../../../shared/musicPrompts/musicPrompt'
import { telemetry } from '../../../../../shared/telemetry'
import { MusicPromptRepository } from '../promptRepository'

type PromptEnv = { Bindings: { STUDIO_DB: D1Database } } & StudioAuthContext
type PromptContext = Context<PromptEnv>

const draftFields = {
  title: Codec.optional(Codec.string),
  use: Codec.optional(Codec.string),
  style: Codec.optional(Codec.string),
  lyrics: Codec.optional(Codec.string),
  exclude: Codec.optional(Codec.string),
  notes: Codec.optional(Codec.string),
}

const repositoryOf = (c: PromptContext) => new MusicPromptRepository(c.env.STUDIO_DB)

const trackTaken = (c: PromptContext, game: string, trackName: string) =>
  c.json({ error: `${game} already has the track ${trackName}` }, 409)

/** The prompt `:id` names, or the answer to send. */
const promptOf = async (c: PromptContext): Promise<FoundRow<MusicPrompt>> =>
  foundRow(c, await repositoryOf(c).get(c.req.param('id') ?? ''), 'No such music prompt')

type DraftBody = { readonly [field in keyof typeof draftFields]?: string }

const checkedDraft = (body: DraftBody) =>
  checkMusicPromptDraft({
    title: body.title ?? '',
    use: body.use ?? '',
    style: body.style ?? '',
    lyrics: body.lyrics ?? '',
    exclude: body.exclude ?? '',
    notes: body.notes ?? '',
  })

export const promptRoutes = new Hono<PromptEnv>()
  .get('/prompts', async (c) => {
    const game = c.req.query('project')?.trim()
    if (!game) return c.json({ error: 'project is required' }, 400)
    return c.json({ prompts: await repositoryOf(c).list(game) })
  })

  .post('/prompts', async (c) => {
    const decoded = await decodedBody(
      c.req,
      Codec.object({ project: Codec.optional(Codec.string), ...draftFields }),
    )
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const game = decoded.value.project?.trim() ?? ''
    if (game === '') return c.json({ error: 'project is required' }, 400)
    const draft = checkedDraft(decoded.value)
    if (!draft.ok) return c.json({ error: draft.reason }, 400)

    const prompt = await repositoryOf(c).create(game, draft.value, c.get('actor').label)
    if (!prompt) return trackTaken(c, game, draft.value.trackName)
    telemetry.trace('musicPrompts', 'music prompt created', {
      game,
      promptId: prompt.id,
      trackName: prompt.trackName,
      actor: prompt.updatedBy,
    })
    return c.json({ prompt }, 201)
  })

  .patch('/prompts/:id', async (c) => {
    const decoded = await decodedBody(
      c.req,
      Codec.object({ revision: Codec.optional(Codec.number), ...draftFields }),
    )
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    if (decoded.value.revision === undefined) {
      return c.json({ error: 'revision (the one edited) is required' }, 400)
    }
    const found = await promptOf(c)
    if (found.refusal) return found.refusal
    const draft = checkedDraft(decoded.value)
    if (!draft.ok) return c.json({ error: draft.reason }, 400)

    const edit = await repositoryOf(c).edit(
      found.row,
      draft.value,
      decoded.value.revision,
      c.get('actor').label,
    )
    if (edit.kind === 'stale') {
      telemetry.trace('musicPrompts', 'stale music prompt edit refused', {
        promptId: found.row.id,
        from: decoded.value.revision,
        latest: edit.revision,
      })
      return c.json({ error: 'Edited elsewhere: reload', revision: edit.revision }, 409)
    }
    if (edit.kind === 'trackTaken') return trackTaken(c, found.row.game, draft.value.trackName)
    if (edit.kind === 'unchanged') return c.json({ prompt: edit.prompt, changed: false })
    telemetry.trace('musicPrompts', 'music prompt edited', {
      promptId: edit.prompt.id,
      revision: edit.prompt.revision,
      actor: edit.prompt.updatedBy,
    })
    return c.json({ prompt: edit.prompt, changed: true })
  })

  .post('/prompts/:id/status', async (c) => {
    const decoded = await decodedBody(c.req, Codec.object({ status: Codec.optional(Codec.string) }))
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const status = decoded.value.status ?? ''
    if (!isMusicPromptStatus(status)) {
      const statuses = MUSIC_PROMPT_STATUSES.join(', ').replace(/, (?=[^,]*$)/, ' or ')
      return c.json({ error: `status is ${statuses}` }, 400)
    }
    const found = await promptOf(c)
    if (found.refusal) return found.refusal
    const prompt = await repositoryOf(c).setStatus(found.row.id, status)
    telemetry.trace('musicPrompts', 'music prompt status set', {
      promptId: found.row.id,
      from: found.row.status,
      to: status,
      actor: c.get('actor').label,
    })
    return c.json({ prompt })
  })

  .get('/prompts/:id/revisions', async (c) => {
    const found = await promptOf(c)
    if (found.refusal) return found.refusal
    return c.json({ revisions: await repositoryOf(c).revisions(found.row.id) })
  })

  .delete('/prompts/:id', async (c) => {
    const found = await promptOf(c)
    if (found.refusal) return found.refusal
    await repositoryOf(c).delete(found.row.id)
    telemetry.trace('musicPrompts', 'music prompt deleted', {
      promptId: found.row.id,
      game: found.row.game,
      trackName: found.row.trackName,
      actor: c.get('actor').label,
    })
    return c.json({ deleted: found.row.id })
  })
