/**
 * Brainstorming's words calls in D1 (docs/specs/008-brainstorm/brainstorming.md, Words): one row per
 * attempt, written before the call goes out, from which the day's neuron budget and an operator's
 * calls a minute are read.
 */

import type { PlayerUid } from '../../../shared/kernel'
import type { BrainstormDatabase, WordCallRow } from './rows'

/** A call that is about to go out: `neurons` is the most it can spend. */
export type WordCallReservation = Pick<
  WordCallRow,
  'id' | 'uid' | 'day' | 'call' | 'model' | 'neurons' | 'createdAt'
>

/** What a call turned out to be. */
export type WordCallOutcome = Pick<
  WordCallRow,
  'ok' | 'neurons' | 'promptTokens' | 'completionTokens' | 'ms'
>

/** What stops a call: the day's neurons, and an operator's calls since a moment. */
export type WordCallLimits = {
  readonly dayNeurons: number
  readonly calls: number
  readonly since: string
}

export type WordCallAdmission = 'reserved' | 'tooFast' | 'budgetSpent'

export class WordCallRepository {
  private readonly database: BrainstormDatabase

  constructor(database: BrainstormDatabase) {
    this.database = database
  }

  /**
   * Writes a call down with the most it can spend, in one statement with the look at both limits, so calls asked for
   * at once count each other.
   */
  async reserve(call: WordCallReservation, limits: WordCallLimits): Promise<WordCallAdmission> {
    const { id, uid, day, model, neurons, createdAt } = call
    const written = await this.database
      .prepare(
        `INSERT INTO brainstormWordCalls
           (id, uid, day, call, model, ok, neurons, promptTokens, completionTokens, ms, createdAt)
         SELECT ?, ?, ?, ?, ?, 0, ?, 0, 0, 0, ?
         WHERE (SELECT COUNT(*) FROM brainstormWordCalls WHERE uid = ? AND createdAt > ?) < ?
           AND (SELECT COALESCE(SUM(neurons), 0) FROM brainstormWordCalls WHERE day = ?) < ?`,
      )
      .bind(
        id,
        uid,
        day,
        call.call,
        model,
        neurons,
        createdAt,
        uid,
        limits.since,
        limits.calls,
        day,
        limits.dayNeurons,
      )
      .run()
    if (written.meta.changes === 1) return 'reserved'
    return (await this.callsSince(uid, limits.since)) >= limits.calls ? 'tooFast' : 'budgetSpent'
  }

  /** Sets a reserved call right with what it was and spent. */
  async settle(id: string, outcome: WordCallOutcome): Promise<void> {
    await this.database
      .prepare(
        'UPDATE brainstormWordCalls SET ok = ?, neurons = ?, promptTokens = ?, completionTokens = ?, ms = ? WHERE id = ?',
      )
      .bind(
        outcome.ok ? 1 : 0,
        outcome.neurons,
        outcome.promptTokens,
        outcome.completionTokens,
        outcome.ms,
        id,
      )
      .run()
  }

  /** The neurons every operator's words calls spent on a UTC day: the account's free neurons are shared. */
  async spentNeurons(day: string): Promise<number> {
    const row = await this.database
      .prepare('SELECT COALESCE(SUM(neurons), 0) AS spent FROM brainstormWordCalls WHERE day = ?')
      .bind(day)
      .first<{ spent: number }>()
    return row?.spent ?? 0
  }

  async callsSince(uid: PlayerUid, since: string): Promise<number> {
    const row = await this.database
      .prepare('SELECT COUNT(*) AS n FROM brainstormWordCalls WHERE uid = ? AND createdAt > ?')
      .bind(uid, since)
      .first<{ n: number }>()
    return row?.n ?? 0
  }
}
