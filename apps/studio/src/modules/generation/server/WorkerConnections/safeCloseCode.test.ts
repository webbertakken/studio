/**
 * Tests for the close-code sanitiser used by the WorkerConnections DO.
 *
 * RFC 6455 forbids 1005/1006 (and other pseudo-codes) inside a close
 * frame.  Cloudflare hands these to us anyway when a peer crashes;
 * the DO must replace them with `1000` before echoing them back, or
 * the client sees a misleading 1006.
 */
import { describe, expect, it } from 'vitest'
import { safeCloseCode } from './safeCloseCode'

describe('safeCloseCode', () => {
  it.each([1000, 1001, 1011])('passes through %i unchanged', (code) => {
    expect(safeCloseCode(code)).toBe(code)
  })

  it.each([3000, 4000, 4001, 4999])('passes through application code %i unchanged', (code) => {
    expect(safeCloseCode(code)).toBe(code)
  })

  it.each([1002, 1005, 1006, 1015])('replaces forbidden code %i with 1000', (code) => {
    expect(safeCloseCode(code)).toBe(1000)
  })
})
