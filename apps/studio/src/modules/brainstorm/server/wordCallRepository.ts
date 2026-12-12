/**
 * Brainstorming's words calls in D1 (docs/specs/015-studio/brainstorming.md, Words): one row per
 * attempt, from which the day's neuron budget and an operator's calls a minute are read.
 */

import type { PlayerUid } from '../../../shared/kernel'
import type { BrainstormDatabase, WordCallRow } from './rows'

export class WordCallRepository {
  private readonly database: BrainstormDatabase

  constructor(database: BrainstormDatabase) {
    this.database = database
  }

  async recordWordCall(call: WordCallRow): Promise<void> {
    await this.database
      .prepare(
        'INSERT INTO brainstormWordCalls (id, uid, day, call, model, ok, neurons, promptTokens, completionTokens, ms, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        call.id,
        call.uid,
        call.day,
        call.call,
        call.model,
        call.ok ? 1 : 0,
        call.neurons,
        call.promptTokens,
        call.completionTokens,
        call.ms,
        call.createdAt,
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
