// Rules: scope.md (Migration from minis studio): the studio's files copy into studio-assets, incrementally, verified.
import { describe, expect, it } from 'vitest'
import { type ListedObject, planCopy, verifyCopy } from './copyAssetsFromMinis'

const object = (key: string, etag: string): ListedObject => ({
  key,
  etag,
  size: 1,
  contentType: 'image/webp',
})
const MD5_A = 'a'.repeat(32)
const MD5_B = 'b'.repeat(32)

describe('planCopy', () => {
  it('copies what the destination lacks or holds with other bytes, and skips what it holds', () => {
    const plan = planCopy(
      [object('new', MD5_A), object('same', MD5_A), object('changed', MD5_A)],
      [object('same', MD5_A), object('changed', MD5_B), object('only-there', MD5_B)],
    )
    expect(plan.copy.map((each) => each.key)).toEqual(['new', 'changed'])
    expect(plan.same).toBe(1)
  })

  it('copies a multipart object again, since its etag is no MD5', () => {
    const plan = planCopy([object('big', `${MD5_A}-3`)], [object('big', MD5_A)])
    expect(plan.copy).toHaveLength(1)
  })
})

describe('verifyCopy', () => {
  it('names every source object the destination does not hold with the same MD5', () => {
    const missing = verifyCopy(
      [
        object('ok', MD5_A),
        object('wrong', MD5_A),
        object('gone', MD5_A),
        object('big', `${MD5_B}-2`),
      ],
      [object('ok', MD5_A), object('wrong', MD5_B), object('big', MD5_B)],
      (key) => (key === 'big' ? MD5_B : undefined),
    )
    expect(missing).toEqual(['wrong', 'gone'])
  })

  it('names a multipart object whose bytes were never hashed', () => {
    expect(
      verifyCopy([object('big', `${MD5_B}-2`)], [object('big', MD5_B)], () => undefined),
    ).toEqual(['big'])
  })
})
