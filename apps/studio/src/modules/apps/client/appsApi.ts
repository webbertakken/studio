// The connected apps' calls from the app (public-api.md, Apps).
import { callApi, commandApi, jsonBody } from '../../../client/api'
import {
  appViewSchema,
  approvedAppSchema,
  handedTokenSchema,
  rotatedSecretSchema,
} from '../../../shared/apps'
import { pageSchema } from '../../../shared/team'
import { telemetry } from '../../../shared/telemetry'

/** The apps for the shell; the shell still draws when they cannot be read, without them. */
export const loadApps = async () => {
  const result = await callApi('/apps', pageSchema(appViewSchema))
  if (result.ok) return result.value.items
  telemetry.degraded('apps', 'connected apps could not be read; the shell shows none', {
    status: result.status,
    code: result.error.code,
  })
  return []
}

export const appsApi = {
  add: (origin: string) =>
    callApi('/apps', appViewSchema, { method: 'POST', ...jsonBody({ origin }) }),
  approve: (appId: string) =>
    callApi(`/apps/${appId}/approve`, approvedAppSchema, { method: 'POST' }),
  reread: (appId: string) => callApi(`/apps/${appId}/reread`, appViewSchema, { method: 'POST' }),
  rotateSecret: (appId: string) =>
    callApi(`/apps/${appId}/secret`, rotatedSecretSchema, { method: 'POST' }),
  setEnabled: (appId: string, enabled: boolean) =>
    callApi(`/apps/${appId}`, appViewSchema, { method: 'PATCH', ...jsonBody({ enabled }) }),
  remove: (appId: string) => commandApi(`/apps/${appId}`, { method: 'DELETE' }),
  handToken: (appId: string) =>
    callApi(`/apps/${appId}/token`, handedTokenSchema, { method: 'POST' }),
  // The app store (connected-apps.md, App store): a person installs or removes an app; the owner offers it.
  install: (appId: string) => commandApi(`/apps/${appId}/install`, { method: 'POST' }),
  uninstall: (appId: string) => commandApi(`/apps/${appId}/install`, { method: 'DELETE' }),
  allow: (appId: string, memberId: string) =>
    commandApi(`/apps/${appId}/members/${memberId}`, { method: 'PUT' }),
  withdraw: (appId: string, memberId: string) =>
    commandApi(`/apps/${appId}/members/${memberId}`, { method: 'DELETE' }),
} as const

export type AppsApi = typeof appsApi
