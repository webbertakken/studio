// Rules: information-architecture.md (Library): the browser that first shows a large picture makes its small version,
// one at a time, once, and leaves a picture that is small already as it is.
import { describe, expect, it, vi } from 'vitest'
import type { ApiResult } from '../../../client/api'
import type { LibraryItem } from '../../../shared/library'
import { installTelemetrySink } from '../../../test/telemetrySink'
import { createSmallPictures, type ShownPicture, smallSizeOf } from './smallPictures'

const large = { naturalWidth: 1536, naturalHeight: 1024 }
const small = new Blob(['small'], { type: 'image/webp' })

const refused = (status: number): ApiResult<LibraryItem> => ({
  ok: false,
  status,
  error: { error: 'no', code: 'refused' },
})

const made = ({
  shrink = async () => small,
  answer = async () => refused(409),
}: {
  shrink?: (picture: ShownPicture) => Promise<Blob | null>
  answer?: () => Promise<ApiResult<LibraryItem>>
} = {}) => {
  const keepPoster = vi.fn((_id: string, _picture: Blob) => answer())
  const shrunk = vi.fn(shrink)
  return { keepPoster, shrunk, pictures: createSmallPictures({ keepPoster }, shrunk) }
}

describe('smallSizeOf', () => {
  it('fits the longest side and keeps the proportions', () => {
    expect(smallSizeOf(large)).toEqual({ width: 640, height: 427 })
    expect(smallSizeOf({ naturalWidth: 1000, naturalHeight: 2000 })).toEqual({
      width: 320,
      height: 640,
    })
    expect(smallSizeOf({ naturalWidth: 10_000, naturalHeight: 4 })).toEqual({
      width: 640,
      height: 1,
    })
  })

  it('answers none for a picture that is small already, or did not load', () => {
    expect(smallSizeOf({ naturalWidth: 640, naturalHeight: 640 })).toBeNull()
    expect(smallSizeOf({ naturalWidth: 0, naturalHeight: 0 })).toBeNull()
  })
})

describe('createSmallPictures', () => {
  it('keeps the small version of a picture shown, once', async () => {
    const { keepPoster, pictures } = made()
    void pictures.offer('picture.a', large)
    await pictures.offer('picture.a', large)
    expect(keepPoster).toHaveBeenCalledExactlyOnceWith('picture.a', small)
  })

  it('leaves a small picture as it is', async () => {
    const { keepPoster, shrunk, pictures } = made()
    await pictures.offer('picture.a', { naturalWidth: 512, naturalHeight: 512 })
    expect(shrunk).not.toHaveBeenCalled()
    expect(keepPoster).not.toHaveBeenCalled()
  })

  it('makes one at a time, so a full wall stays quick', async () => {
    let making = 0
    let most = 0
    const { keepPoster, pictures } = made({
      shrink: async () => {
        making += 1
        most = Math.max(most, making)
        await Promise.resolve()
        making -= 1
        return small
      },
    })
    await Promise.all(['a', 'b', 'c'].map((id) => pictures.offer(id, large)))
    expect(most).toBe(1)
    expect(keepPoster).toHaveBeenCalledTimes(3)
  })

  it('says why one was not kept, and goes on with the next', async () => {
    const sink = installTelemetrySink()
    const { keepPoster, pictures } = made({
      shrink: vi
        .fn<() => Promise<Blob | null>>()
        .mockRejectedValueOnce(new Error('no canvas'))
        .mockResolvedValueOnce(null)
        .mockResolvedValue(small),
      answer: vi
        .fn<() => Promise<ApiResult<LibraryItem>>>()
        .mockResolvedValueOnce(refused(500))
        .mockResolvedValue(refused(409)),
    })
    await Promise.all(['a', 'b', 'c', 'd'].map((id) => pictures.offer(id, large)))
    expect(keepPoster.mock.calls.map(([id]) => id)).toEqual(['c', 'd'])
    // Another browser that gave it first (409) is no fault.
    expect(sink.entries.filter(({ channel }) => channel === 'degraded')).toHaveLength(3)
    sink.uninstall()
  })
})
