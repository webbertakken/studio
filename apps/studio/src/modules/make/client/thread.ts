// A member's thread as works and versions (information-architecture.md, Home and Make): a work is
// a picture and every picture made from it; its versions run oldest first. The work in focus is
// the newest work; its version in focus the chosen one, else the newest that landed.
import type { PlaygroundImage } from '../../../shared/types/playground'

export type Work = {
  readonly rootId: string
  readonly versions: ReadonlyArray<PlaygroundImage>
}

const rootIdOf = (image: PlaygroundImage, byId: ReadonlyMap<string, PlaygroundImage>): string => {
  let current = image
  const seen = new Set<string>()
  while (current.parentId !== null && !seen.has(current.id)) {
    seen.add(current.id)
    const parent = byId.get(current.parentId)
    if (!parent) break
    current = parent
  }
  return current.id
}

/** The works of a thread, newest first (by their newest version). */
export const worksOf = (images: ReadonlyArray<PlaygroundImage>): ReadonlyArray<Work> => {
  const byId = new Map(images.map((image) => [image.id, image]))
  const groups = new Map<string, PlaygroundImage[]>()
  for (const image of images.toSorted((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  )) {
    const rootId = rootIdOf(image, byId)
    groups.set(rootId, [...(groups.get(rootId) ?? []), image])
  }
  return [...groups.entries()]
    .map(([rootId, versions]) => ({ rootId, versions }))
    .toSorted((left, right) =>
      (right.versions.at(-1)?.createdAt ?? '').localeCompare(left.versions.at(-1)?.createdAt ?? ''),
    )
}

/** The work holding a picture, else the newest work. */
export const workInFocus = (works: ReadonlyArray<Work>, chosenId?: string): Work | undefined =>
  (chosenId
    ? works.find((work) => work.versions.some((each) => each.id === chosenId))
    : undefined) ?? works[0]

/** The version in focus: the chosen one, else the newest that is running or landed. */
export const versionInFocus = (work: Work, chosenId?: string): PlaygroundImage | undefined =>
  work.versions.find((each) => each.id === chosenId) ?? work.versions.at(-1)

/** A work's title: the words it started from. */
export const titleOf = (work: Work): string => {
  const first = work.versions.find((each) => each.prompt)
  return first?.prompt ?? 'Uploaded picture'
}

/** The 1-based number of a version within its work. */
export const versionNumberOf = (work: Work, imageId: string): number =>
  work.versions.findIndex((each) => each.id === imageId) + 1

/** Whether anything in the thread is still running, so the page reads again. */
export const isRunning = (images: ReadonlyArray<PlaygroundImage>): boolean =>
  images.some((image) => image.status === 'pending' || image.status === 'landed')
