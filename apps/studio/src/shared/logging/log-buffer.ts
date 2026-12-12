import type { LogEntry } from './types'

const DEFAULT_CAPACITY = 250

export class LogBuffer {
  private readonly entries: LogEntry[] = []
  private readonly capacity: number

  constructor(capacity = DEFAULT_CAPACITY) {
    this.capacity = capacity
  }

  push(entry: LogEntry): void {
    if (this.entries.length >= this.capacity) {
      this.entries.shift()
    }
    this.entries.push(entry)
  }

  getAll(): readonly LogEntry[] {
    return [...this.entries]
  }

  clear(): void {
    this.entries.length = 0
  }

  get size(): number {
    return this.entries.length
  }
}
