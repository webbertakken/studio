// A picture handed to the page: pasted, or dropped anywhere on it (information-architecture.md, Make).
import { useEffect, useEffectEvent, useState } from 'react'

const PICTURE = /^image\//u

const pictureIn = (data: DataTransfer | null): File | undefined =>
  Array.from(data?.files ?? []).find((file) => PICTURE.test(file.type))

const carriesFiles = (data: DataTransfer | null): boolean => data?.types.includes('Files') ?? false

/** A browser tells what kind of file is held over it, never the file itself. */
const carriesPicture = (data: DataTransfer | null): boolean =>
  Array.from(data?.items ?? []).some((item) => PICTURE.test(item.type))

/** An open dialog lies over the page, and takes what is handed to it itself. */
const isCovered = (): boolean => document.querySelector('dialog[open]') !== null

/** Hands `onPicture` each picture while `listens`; answers whether one is held over the page now. */
export const usePictureHanded = (onPicture: (picture: File) => void, listens = true): boolean => {
  const [held, setHeld] = useState(false)
  const take = useEffectEvent(onPicture)
  useEffect(() => {
    if (!listens) return undefined
    const onPaste = (event: ClipboardEvent) => {
      const picture = pictureIn(event.clipboardData)
      // Words copied from a document come with a picture of themselves; they stay words.
      if (!picture || isCovered() || event.clipboardData?.types.includes('text/plain')) return
      event.preventDefault()
      take(picture)
    }
    const onOver = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer) || isCovered()) return
      // Without this the browser opens the file in place of the studio, and the words are gone.
      event.preventDefault()
      setHeld(carriesPicture(event.dataTransfer))
    }
    const onLeave = (event: DragEvent) => {
      if (!event.relatedTarget) setHeld(false)
    }
    const onDrop = (event: DragEvent) => {
      setHeld(false)
      if (!carriesFiles(event.dataTransfer) || isCovered()) return
      event.preventDefault()
      const picture = pictureIn(event.dataTransfer)
      if (picture) take(picture)
    }
    const listening = new AbortController()
    const { signal } = listening
    document.addEventListener('paste', onPaste, { signal })
    document.addEventListener('dragover', onOver, { signal })
    document.addEventListener('dragleave', onLeave, { signal })
    document.addEventListener('drop', onDrop, { signal })
    return () => listening.abort()
  }, [listens])
  return held && listens
}
