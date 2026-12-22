// What the team's routes answer (public-api.md, Members and Invites). Both sides read these
// schemas: the server types its answers with them, the app validates what it receives.
import { z } from 'zod'
import { roles } from './roles'

const role = z.enum(roles)

export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  role,
})

export type Me = z.infer<typeof meSchema>

/** What a person is called: their name, else the name in their e-mail. */
export const personName = (person: Pick<Me, 'name' | 'email'>): string =>
  person.name.trim() || (person.email.split('@')[0] ?? person.email)

export const memberSchema = meSchema.extend({ joinedAt: z.number() })

export type Member = z.infer<typeof memberSchema>

export const openInviteSchema = z.object({
  id: z.string(),
  email: z.string(),
  role,
  invitedBy: z.string(),
  expiresAt: z.number(),
})

export type OpenInvite = z.infer<typeof openInviteSchema>

/** A new invite and its link, shown once: only the token's hash is kept (team.md, Members). */
export const createdInviteSchema = z.object({ invite: openInviteSchema, link: z.string() })

export type CreatedInvite = z.infer<typeof createdInviteSchema>

export const inviteStates = ['open', 'used', 'revoked', 'expired'] as const

export type InviteState = (typeof inviteStates)[number]

export const inviteGreetingSchema = z.object({
  email: z.string(),
  invitedBy: z.string(),
  state: z.enum(inviteStates),
})

export type InviteGreeting = z.infer<typeof inviteGreetingSchema>

export const pageSchema = <Item extends z.ZodType>(item: Item) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() })

export type Page<Item> = { readonly items: ReadonlyArray<Item>; readonly nextCursor: string | null }

/** An invite holds for seven days (team.md, Members). */
export const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000

/** The ways in a studio offers (information-architecture.md, Sign in). */
export const signInMethodsSchema = z.object({ google: z.boolean(), email: z.boolean() })
export type SignInMethods = z.infer<typeof signInMethodsSchema>
