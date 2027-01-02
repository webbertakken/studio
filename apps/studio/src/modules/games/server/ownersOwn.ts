// Whether a word is the studio owner's own (docs/specs/011-games/games.md, Who may see and steer): said in person, and not
// by an agent of theirs.
import { sql } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import { gameWord } from './schema'

export const isOwnersOwn = sql<boolean>`(${gameWord.byAgent} = 0
  AND ${gameWord.saidBy} IN (SELECT ${user.id} FROM ${user} WHERE ${user.role} = 'owner'))`
