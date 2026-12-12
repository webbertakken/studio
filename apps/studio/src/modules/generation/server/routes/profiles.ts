/**
 * CRUD routes for `studioTaskProfiles`.
 *
 * A task profile declares the capability shape a model must support
 * (`requiredFields`) plus profile-level defaults the orchestrator
 * layers under per-game overrides at offer time.  Profile pickers in
 * the Per-game settings UI filter by `requiredFields ⊆
 * model.exposedFields` so the operator can only bind compatible
 * models.
 *
 * Mounted under the studio auth in `../index.ts`.
 */

import { Codec, decodedBody, type Decoded, memberOf } from '../../../../shared/kernel'
import { Text } from '../../../../shared/kernel'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { studioGameSettings, studioModels, studioTaskProfiles } from '../../../../server/db/graphicsSchema'
import { requireStudioAdmin } from '../../../../shared/auth/adminAccess'
import {
  capabilitiesForKind,
  isSubset,
  missingFrom,
  WORKER_TASK_KINDS,
  type WorkerTaskKind,
} from '../../../../shared'
import type { ProfilesAnswer, ProfileView } from '../../../../shared/registry/views'
import { storedRecord, storedStrings } from '../../../../shared/storedJson'
import type { GraphicsApp } from '../types'

const KINDS = [
  'image',
  'llm',
  'audio_stt',
  'audio_tts',
  'video',
] as const satisfies readonly WorkerTaskKind[]

type ProfileInput = {
  id?: string
  displayName: string
  kind: WorkerTaskKind
  requiredFields?: string[]
  inputs?: Record<string, unknown>
  outputs?: Record<string, unknown>
  settings?: Record<string, unknown>
  defaultModelId?: string | null
  enabled?: boolean
}

/** A stored profile's kind; one this build does not know (a newer build's) is an error naming it. */
const kindOf = (kind: string): WorkerTaskKind => {
  const known = memberOf(WORKER_TASK_KINDS, kind)
  if (known === null) throw new Error(`stored profile kind ${kind} is not one this build knows`)
  return known
}

function rowToBase(
  row: typeof studioTaskProfiles.$inferSelect,
): Omit<ProfileView, 'compatibleModelIds'> {
  return {
    id: row.id,
    displayName: row.displayName,
    kind: kindOf(row.kind),
    requiredFields: storedStrings(row.requiredFieldsJson),
    inputs: storedRecord(row.inputsJson),
    outputs: storedRecord(row.outputsJson),
    settings: storedRecord(row.settingsJson),
    defaultModelId: row.defaultModelId,
    enabled: row.enabled === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/** A profile as a request carries it: any field may be missing, its kind any string. */
const profileBody = Codec.object({
  id: Codec.optional(Codec.string),
  displayName: Codec.optional(Codec.string),
  kind: Codec.optional(Codec.string),
  requiredFields: Codec.optional(Codec.array(Codec.string)),
  inputs: Codec.optional(Codec.record(Codec.unknown)),
  outputs: Codec.optional(Codec.record(Codec.unknown)),
  settings: Codec.optional(Codec.record(Codec.unknown)),
  defaultModelId: Codec.optional(Codec.nullable(Codec.string)),
  enabled: Codec.optional(Codec.boolean),
})

type ProfileBody = Decoded<typeof profileBody>

type ProfileFailure = { error: string; detail?: string }

const isTaskKind = (kind: string): kind is WorkerTaskKind =>
  KINDS.some((candidate) => candidate === kind)

/** The profile a body describes, or why it cannot be one. */
function checkedProfile(
  input: ProfileBody,
): { ok: true; value: ProfileInput } | { ok: false; failure: ProfileFailure } {
  const displayName = Text.nonEmpty(input.displayName?.trim())
  if (displayName === undefined) return { ok: false, failure: { error: 'displayName is required' } }
  const { kind } = input
  if (kind === undefined || !isTaskKind(kind)) {
    return { ok: false, failure: { error: `kind must be one of ${KINDS.join(', ')}` } }
  }
  const allowed: readonly string[] = capabilitiesForKind(kind)
  const required = input.requiredFields ?? []
  const outOfKind = missingFrom(required, allowed)
  if (outOfKind.length > 0) {
    return {
      ok: false,
      failure: {
        error: 'requiredFields contain slugs not valid for this kind',
        detail: outOfKind.join(', '),
      },
    }
  }
  return { ok: true, value: { ...input, displayName: input.displayName ?? displayName, kind } }
}

async function computeCompatibleModelIds(
  database: GraphicsApp['Variables']['database'],
  kind: WorkerTaskKind,
  requiredFields: readonly string[],
): Promise<string[]> {
  const rows = await database
    .select({ id: studioModels.id, exposedFieldsJson: studioModels.exposedFieldsJson })
    .from(studioModels)
    .where(eq(studioModels.kind, kind))
    .all()
  return rows
    .filter((row) => isSubset(requiredFields, storedStrings(row.exposedFieldsJson)))
    .map((row) => row.id)
}

export const profilesRoutes = new Hono<GraphicsApp>()

  .get('/profiles', async (c) => {
    const asked = c.req.query('kind')
    const kind = memberOf(WORKER_TASK_KINDS, asked)
    // A kind this build does not know names no profile.
    if (asked !== undefined && kind === null)
      return c.json({ profiles: [] } satisfies ProfilesAnswer)
    const database = c.get('database')
    const rows = kind
      ? await database
          .select()
          .from(studioTaskProfiles)
          .where(eq(studioTaskProfiles.kind, kind))
          .all()
      : await database.select().from(studioTaskProfiles).all()
    const profiles: ProfileView[] = []
    for (const row of rows) {
      const base = rowToBase(row)
      profiles.push({
        ...base,
        compatibleModelIds: await computeCompatibleModelIds(
          database,
          base.kind,
          base.requiredFields,
        ),
      })
    }
    return c.json({ profiles } satisfies ProfilesAnswer)
  })

  .get('/profiles/:id', async (c) => {
    const id = c.req.param('id')
    const database = c.get('database')
    const row = await database
      .select()
      .from(studioTaskProfiles)
      .where(eq(studioTaskProfiles.id, id))
      .get()
    if (!row) return c.json({ error: 'profile not found' }, 404)
    const base = rowToBase(row)
    return c.json({
      ...base,
      compatibleModelIds: await computeCompatibleModelIds(database, base.kind, base.requiredFields),
    } satisfies ProfileView)
  })

  .post('/profiles', requireStudioAdmin, async (c) => {
    const decoded = await decodedBody(c.req, profileBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const checked = checkedProfile(decoded.value)
    if (!checked.ok) return c.json(checked.failure, 400)
    const body = checked.value
    const database = c.get('database')
    const id = Text.nonEmpty(body.id?.trim()) ?? crypto.randomUUID()
    const existing = await database
      .select()
      .from(studioTaskProfiles)
      .where(eq(studioTaskProfiles.id, id))
      .get()
    if (existing) return c.json({ error: `profile id "${id}" already exists` }, 409)

    if (body.defaultModelId) {
      const model = await database
        .select({ kind: studioModels.kind, exposedFieldsJson: studioModels.exposedFieldsJson })
        .from(studioModels)
        .where(eq(studioModels.id, body.defaultModelId))
        .get()
      if (!model) return c.json({ error: 'defaultModelId references a non-existent model' }, 400)
      if (model.kind !== body.kind) {
        return c.json({ error: 'defaultModelId kind does not match profile kind' }, 400)
      }
      if (!isSubset(body.requiredFields ?? [], storedStrings(model.exposedFieldsJson))) {
        return c.json({ error: 'defaultModelId does not expose every required field' }, 400)
      }
    }

    const fresh = await database
      .insert(studioTaskProfiles)
      .values({
        id,
        displayName: body.displayName,
        kind: body.kind,
        requiredFieldsJson: JSON.stringify(body.requiredFields ?? []),
        inputsJson: JSON.stringify(body.inputs ?? {}),
        outputsJson: JSON.stringify(body.outputs ?? {}),
        settingsJson: JSON.stringify(body.settings ?? {}),
        defaultModelId: body.defaultModelId ?? null,
        enabled: body.enabled === false ? 0 : 1,
      })
      .returning()
      .get()
    return c.json(
      {
        ...rowToBase(fresh),
        compatibleModelIds: await computeCompatibleModelIds(
          database,
          body.kind,
          body.requiredFields ?? [],
        ),
      },
      201,
    )
  })

  .patch('/profiles/:id', requireStudioAdmin, async (c) => {
    const id = c.req.param('id')
    const decoded = await decodedBody(c.req, profileBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const body = decoded.value
    const database = c.get('database')
    const existing = await database
      .select()
      .from(studioTaskProfiles)
      .where(eq(studioTaskProfiles.id, id))
      .get()
    if (!existing) return c.json({ error: 'profile not found' }, 404)

    const draft: ProfileBody = {
      displayName: body.displayName ?? existing.displayName,
      kind: body.kind ?? existing.kind,
      requiredFields: body.requiredFields ?? storedStrings(existing.requiredFieldsJson),
      inputs: body.inputs ?? storedRecord(existing.inputsJson),
      outputs: body.outputs ?? storedRecord(existing.outputsJson),
      settings: body.settings ?? storedRecord(existing.settingsJson),
      defaultModelId:
        body.defaultModelId === undefined ? existing.defaultModelId : body.defaultModelId,
      enabled: body.enabled ?? existing.enabled === 1,
    }
    const checked = checkedProfile(draft)
    if (!checked.ok) return c.json(checked.failure, 400)
    const merged = checked.value

    const [fresh] = await database
      .update(studioTaskProfiles)
      .set({
        displayName: merged.displayName,
        kind: merged.kind,
        requiredFieldsJson: JSON.stringify(merged.requiredFields ?? []),
        inputsJson: JSON.stringify(merged.inputs ?? {}),
        outputsJson: JSON.stringify(merged.outputs ?? {}),
        settingsJson: JSON.stringify(merged.settings ?? {}),
        defaultModelId: merged.defaultModelId ?? null,
        enabled: merged.enabled === false ? 0 : 1,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(studioTaskProfiles.id, id))
      .returning()
      .all()
    if (!fresh) return c.json({ error: 'profile not found' }, 404)
    return c.json({
      ...rowToBase(fresh),
      compatibleModelIds: await computeCompatibleModelIds(
        database,
        merged.kind,
        merged.requiredFields ?? [],
      ),
    } satisfies ProfileView)
  })

  .delete('/profiles/:id', requireStudioAdmin, async (c) => {
    const id = c.req.param('id')
    const database = c.get('database')
    const references = await database
      .select({ gameId: studioGameSettings.gameId, profileKey: studioGameSettings.profileKey })
      .from(studioGameSettings)
      .where(eq(studioGameSettings.profileId, id))
      .all()
    if (references.length > 0) {
      return c.json(
        {
          error: 'profile is referenced by one or more per-game settings',
          referencedBy: references.map((r) => `${r.gameId}:${r.profileKey}`),
        },
        409,
      )
    }
    const result = await database
      .delete(studioTaskProfiles)
      .where(eq(studioTaskProfiles.id, id))
      .run()
    if (result.meta.changes === 0) return c.json({ error: 'profile not found' }, 404)
    return c.json({ ok: true })
  })
