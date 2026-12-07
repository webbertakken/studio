// The team's calls from the app (public-api.md, Members and Invites).
import { callApi, commandApi, jsonBody } from '../../../client/api'
import type { Role } from '../../../shared/roles'
import {
  createdInviteSchema,
  memberSchema,
  openInviteSchema,
  pageSchema,
} from '../../../shared/team'

export const loadTeam = async () => {
  const [members, invites] = await Promise.all([
    callApi('/members', pageSchema(memberSchema)),
    callApi('/invites', pageSchema(openInviteSchema)),
  ])
  if (!members.ok) throw new Error(members.error.error)
  if (!invites.ok) throw new Error(invites.error.error)
  return { members: members.value.items, invites: invites.value.items }
}

export const teamApi = {
  invite: (email: string, role: Role) =>
    callApi('/invites', createdInviteSchema, { method: 'POST', ...jsonBody({ email, role }) }),
  revoke: (inviteId: string) => commandApi(`/invites/${inviteId}`, { method: 'DELETE' }),
  changeRole: (memberId: string, role: Role) =>
    commandApi(`/members/${memberId}`, { method: 'PATCH', ...jsonBody({ role }) }),
  remove: (memberId: string) => commandApi(`/members/${memberId}`, { method: 'DELETE' }),
} as const

export type TeamApi = typeof teamApi
