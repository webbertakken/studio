// Roles (team.md, Members): the owner runs the team; members do everything else.

export const roles = ['owner', 'member'] as const

export type Role = (typeof roles)[number]

export const isRole = (value: unknown): value is Role => roles.some((role) => role === value)
