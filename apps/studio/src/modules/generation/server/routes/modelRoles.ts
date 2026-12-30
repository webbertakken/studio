/**
 * Model roles (public-api.md, Models): the global default model per role (the owner only) and each
 * project's override (any member), both refused for a model the studio cannot run in the role's
 * mode, both audited, and the one resolver every caller reads.
 */

import { Hono, type Context } from 'hono'
import { retryableD1 } from '../../../../server/db/withD1Retry'
import { productionRouteOf } from '../../../../shared/hosted/routes'
import { parsedBody } from '../../../../shared/kernel'
import { planRun } from '../../../../shared/roles/planRun'
import { telemetry } from '../../../../shared/telemetry'
import { type JudgeRole, parseJudgeRole } from '../../../../shared/types/judgeRoles'
import {
  eligibilityFor,
  parseModelRole,
  parseRoleChoice,
  perModelRole,
  resolveModelRole,
  type ModelRole,
  type ModelRolesView,
  type ProjectModelRolesView,
  type RolePlanView,
} from '../../../../shared/types/modelRoles'
import { isJudge } from '../hearings/hearings'
import { ModelRoleRepository } from '../roles/modelRoleRepository'
import type { GraphicsApp } from '../types'

type RolesContext = Context<GraphicsApp>

/** A project id: a short slug, as every stored job and asset key carries one. */
const PROJECT_ID = /^[a-zA-Z0-9_-]{1,64}$/

const ROLE_REFUSAL = 'role must be remove, change or generate'
const DEFAULT_ROLE_REFUSAL = `${ROLE_REFUSAL}, or judge_sound or judge_music`

const now = (): string => new Date().toISOString()

const repositoryOf = (c: RolesContext) => new ModelRoleRepository(retryableD1(c.env.STUDIO_DB))

const reject = (c: RolesContext, status: 400 | 403 | 404, error: string, fields = {}) => {
  telemetry.degraded('roles', 'model role rejected', { status, error, ...fields })
  return c.json({ error }, status)
}

const projectView = async (c: RolesContext, projectId: string): Promise<ProjectModelRolesView> => {
  const repository = repositoryOf(c)
  const [defaults, overrides] = await Promise.all([
    repository.defaults(),
    repository.overrides(projectId),
  ])
  const at = now()
  // What a run of each role would be, so a connected app shows its model and price before it runs.
  const planOf = (role: ModelRole): RolePlanView => {
    const planned = planRun({ role, gameId: projectId, modelId: null, at }, defaults, overrides)
    if (!planned.ok) return { ok: false, message: planned.message }
    const { modelId, route, provider, estimateUsd } = planned.plan
    return { ok: true, modelId, route, provider, estimateUsd }
  }
  const roles = perModelRole((role) => ({
    override: overrides.find((entry) => entry.role === role)?.modelId ?? null,
    resolved: resolveModelRole(role, projectId, defaults, overrides),
    plan: planOf(role),
  }))
  return { projectId, roles }
}

/** Refuse a model that may not fill the role; undefined when it may. */
const refuseIneligible = (c: RolesContext, role: ModelRole, modelId: string) => {
  const eligibility = eligibilityFor(role, modelId, productionRouteOf(modelId)?.modes ?? null)
  if (eligibility.ok) return undefined
  return reject(c, eligibility.code === 'unknownModel' ? 404 : 400, eligibility.message, {
    role,
    modelId,
    code: eligibility.code,
  })
}

/** Refuse a model as a default: a judge is one of the registry, and no benchmark of pictures knows it. */
const refuseAsDefault = async (c: RolesContext, role: ModelRole | JudgeRole, modelId: string) => {
  const picturing = parseModelRole(role)
  if (picturing !== null) return refuseIneligible(c, picturing, modelId)
  if (await isJudge(c.get('database'), modelId)) return undefined
  return reject(c, 404, `${modelId} is no judge the registry has switched on`, { role, modelId })
}

const defaultOf = async (
  repository: ModelRoleRepository,
  role: ModelRole | JudgeRole,
): Promise<string | null> => {
  const judging = parseJudgeRole(role)
  if (judging !== null) return (await repository.judges())[judging]?.modelId ?? null
  const picturing = parseModelRole(role)
  return picturing === null ? null : (await repository.defaults())[picturing]
}

export const modelRoleRoutes = new Hono<GraphicsApp>()
  .get('/model-roles', async (c) => {
    const repository = repositoryOf(c)
    const [defaults, overrides, records, judges] = await Promise.all([
      repository.defaults(),
      repository.overrides(),
      repository.defaultRecords(),
      repository.judges(),
    ])
    const view: ModelRolesView = { defaults, overrides, records, judges }
    return c.json(view)
  })

  .put('/model-roles/defaults/:role', async (c) => {
    const judging = parseJudgeRole(c.req.param('role'))
    const role = judging ?? parseModelRole(c.req.param('role'))
    if (role === null) return reject(c, 400, DEFAULT_ROLE_REFUSAL)
    if (c.get('role') !== 'owner')
      return reject(c, 403, 'only the owner sets a global default', { role })
    const parsed = parseRoleChoice(await parsedBody(c.req))
    if (!parsed.ok) return reject(c, 400, parsed.error, { role })
    const { modelId, reason } = parsed.value
    if (modelId === null) return reject(c, 400, 'a global default needs a model', { role })
    const refused = await refuseAsDefault(c, role, modelId)
    if (refused) return refused
    const repository = repositoryOf(c)
    const before = await defaultOf(repository, role)
    if (before !== modelId) {
      await repository.setDefault(role, modelId, c.get('actor').label, now())
      await c.get('auditLog').record({
        actor: c.get('actor'),
        action: 'modelRoleDefaultChanged',
        target: `modelRole:${role}`,
        detail: { role, from: before, to: modelId, reason },
      })
      c.set('audited', true)
      telemetry.trace('roles', 'global default set', { role, from: before, to: modelId })
    }
    return c.json({ role, modelId, changed: before !== modelId })
  })

  .get('/model-roles/projects/:projectId', async (c) => {
    const projectId = c.req.param('projectId')
    if (!PROJECT_ID.test(projectId)) return reject(c, 400, 'not a project id', { projectId })
    return c.json(await projectView(c, projectId))
  })

  .put('/model-roles/projects/:projectId/:role', async (c) => {
    const projectId = c.req.param('projectId')
    if (!PROJECT_ID.test(projectId)) return reject(c, 400, 'not a project id', { projectId })
    const role = parseModelRole(c.req.param('role'))
    if (role === null) return reject(c, 400, ROLE_REFUSAL, { projectId })
    const parsed = parseRoleChoice(await parsedBody(c.req))
    if (!parsed.ok) return reject(c, 400, parsed.error, { projectId, role })
    const { modelId, reason } = parsed.value
    if (modelId !== null) {
      const refused = refuseIneligible(c, role, modelId)
      if (refused) return refused
    }
    const repository = repositoryOf(c)
    const before = (await repository.overrides(projectId)).find((entry) => entry.role === role)
    const from = before?.modelId ?? null
    if (from !== modelId) {
      await repository.setOverride(projectId, role, modelId, c.get('actor').label, now())
      await c.get('auditLog').record({
        actor: c.get('actor'),
        action: 'modelRoleOverrideChanged',
        target: `modelRole:${projectId}:${role}`,
        detail: { projectId, role, from, to: modelId, reason },
      })
      c.set('audited', true)
      telemetry.trace('roles', 'project override set', { projectId, role, from, to: modelId })
    }
    return c.json(await projectView(c, projectId))
  })

  .get('/model-roles/history', async (c) => {
    const asked = c.req.query('role')
    const role = parseJudgeRole(asked) ?? parseModelRole(asked)
    if (role === null) return reject(c, 400, DEFAULT_ROLE_REFUSAL)
    const projectId = c.req.query('project')
    const target = projectId ? `modelRole:${projectId}:${role}` : `modelRole:${role}`
    return c.json({ entries: await c.get('auditLog').forTarget(target) })
  })
