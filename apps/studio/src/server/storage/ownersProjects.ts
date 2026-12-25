/**
 * The projects only the studio's owner reads (public-api.md, The owner's projects): a project whose name ends in
 * `-audition`. Its jobs, their words and its files are the owner's in person, whoever queued them.
 */
import type { Role } from '../../shared/roles'

const ENDING = '-audition'

const has = (project: string): boolean => project.endsWith(ENDING)

export const OwnersProjects = {
  has,

  /** Whether a caller of `role` may open `project`. */
  areOpenTo: (role: Role, project: string): boolean => role === 'owner' || !has(project),

  /** The same of a row, in SQL: true when the project that `column` names is none of the owner's. */
  leftOut: (column: string): string => `substr(${column}, -${ENDING.length}) <> '${ENDING}'`,

  /** Why a caller of `role` may not make anything in `project`, or null when they may. It says the rule of names. */
  refusal: (
    role: Role,
    project: string,
  ): { readonly error: string; readonly code: string } | null =>
    OwnersProjects.areOpenTo(role, project)
      ? null
      : {
          error: `A project whose name ends in ${ENDING} is the studio owner’s`,
          code: 'owner_only',
        },
} as const
