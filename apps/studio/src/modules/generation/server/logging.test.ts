import { describe, it, expect, beforeEach } from 'vitest'
import { workerLog, getWorkerLogs, clearWorkerLogs } from './logging'

beforeEach(() => {
  clearWorkerLogs()
})

describe('workerLog', () => {
  it('pushes entries to the buffer', () => {
    workerLog({
      category: 'test',
      method: 'GET',
      path: '/api/test',
      status: 200,
      durationMs: 10,
    })

    expect(getWorkerLogs()).toHaveLength(1)
    expect(getWorkerLogs()[0]!.category).toBe('test')
  })

  it('fills in timestamp automatically', () => {
    workerLog({
      category: 'test',
      method: 'GET',
      path: '/api/test',
      status: 200,
      durationMs: 5,
    })

    const entry = getWorkerLogs()[0]
    expect(entry!.timestamp).toBeTruthy()
    expect(() => new Date(entry!.timestamp)).not.toThrow()
  })

  it('defaults to info level for successful status codes', () => {
    workerLog({
      category: 'test',
      method: 'GET',
      path: '/ok',
      status: 200,
      durationMs: 1,
    })

    expect(getWorkerLogs()[0]!.level).toBe('info')
  })

  it('defaults to error level for status >= 400', () => {
    workerLog({
      category: 'test',
      method: 'GET',
      path: '/fail',
      status: 403,
      durationMs: 1,
    })

    expect(getWorkerLogs()[0]!.level).toBe('error')
  })

  it('respects an explicit level override', () => {
    workerLog({
      category: 'test',
      method: 'GET',
      path: '/warn',
      status: 200,
      durationMs: 1,
      level: 'warn',
    })

    expect(getWorkerLogs()[0]!.level).toBe('warn')
  })
})

describe('getWorkerLogs', () => {
  it('returns entries in insertion order', () => {
    workerLog({ category: 'first', method: 'GET', path: '/a', status: 200, durationMs: 1 })
    workerLog({ category: 'second', method: 'GET', path: '/b', status: 200, durationMs: 2 })
    workerLog({ category: 'third', method: 'GET', path: '/c', status: 200, durationMs: 3 })

    const logs = getWorkerLogs()
    expect(logs.map((e) => e.category)).toEqual(['first', 'second', 'third'])
  })
})

describe('clearWorkerLogs', () => {
  it('empties the buffer', () => {
    workerLog({ category: 'test', method: 'GET', path: '/', status: 200, durationMs: 0 })
    expect(getWorkerLogs()).toHaveLength(1)

    clearWorkerLogs()

    expect(getWorkerLogs()).toHaveLength(0)
  })
})
