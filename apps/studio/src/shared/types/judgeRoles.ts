/**
 * The two roles a judge may fill (docs/specs/009-generation/audio-judges.md, "The judges"): one hears sounds, one
 * hears songs, each with one default for the whole studio. A judge is a model of the registry's kind `audio_judge`.
 */
import { memberOf } from '../kernel'
import type { JudgeSubject } from './audioJudge'

export const JUDGE_ROLES = ['judge_sound', 'judge_music'] as const
export type JudgeRole = (typeof JUDGE_ROLES)[number]

const ROLE_OF: Readonly<Record<JudgeSubject, JudgeRole>> = {
  sound: 'judge_sound',
  music: 'judge_music',
}

export const judgeRoleOf = (subject: JudgeSubject): JudgeRole => ROLE_OF[subject]

export const parseJudgeRole = (value: unknown): JudgeRole | null => memberOf(JUDGE_ROLES, value)

/** Each judge role's value, built by `build`. */
export const perJudgeRole = <T>(build: (role: JudgeRole) => T): Record<JudgeRole, T> => ({
  judge_sound: build('judge_sound'),
  judge_music: build('judge_music'),
})
