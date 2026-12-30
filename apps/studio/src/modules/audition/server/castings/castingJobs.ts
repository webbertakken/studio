/**
 * The names of a casting's jobs (docs/specs/010-audition/castings.md): made from the casting and what the job is for,
 * so that a step that is taken again finds the job it queued, and a job that ends says whose it was.
 */

const ENDED = /^cast-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-/

export const CastingJobs = {
  ofTake: (casting: string, take: string): string => `cast-${casting}-${take}`,
  /** The `nth` hearing of a pass. */
  ofHearing: (casting: string, pass: number, nth: number): string =>
    `cast-${casting}-hearing-${pass}-${nth}`,
  /** Words for one place of a pass, asked the `nth` time. */
  ofWords: (casting: string, pass: number, place: string, nth: number): string =>
    `cast-${casting}-words-${pass}-${place}-${nth}`,
  /** The casting a job was queued for; null for any other job. */
  castingOf: (job: string): string | null => ENDED.exec(job)?.[1] ?? null,
} as const
