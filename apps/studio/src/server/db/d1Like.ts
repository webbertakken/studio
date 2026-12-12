/** The part of a D1 database a repository needs: prepared statements, so tests pass node:sqlite. */
export type D1Like = Pick<D1Database, 'prepare'>
