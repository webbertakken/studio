/** The picture of a report: taken of the page behind the form, or chosen, pasted or dropped by its reporter. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { PICTURE_TYPES, type PictureSource } from '../../../shared/reports/reportsApi'
import { telemetry } from '../../../shared/telemetry'
import { captureScreen, type EncodedScreenshot, screenshotFromFile } from './capture/screenshot'

export type Picture = { readonly data: string; readonly source: PictureSource }

type PictureState =
  | { readonly is: 'none' }
  | { readonly is: 'taking' }
  | { readonly is: 'there'; readonly picture: Picture }
  | { readonly is: 'failed'; readonly why: string }

export type TakePictures = {
  readonly ofPage: (root: HTMLElement) => Promise<EncodedScreenshot>
  readonly ofFile: (file: Blob) => Promise<EncodedScreenshot>
}

const TAKE: TakePictures = { ofPage: captureScreen, ofFile: screenshotFromFile }

const NO_PICTURE_OF_PAGE = 'The page did not let a picture be taken. Choose one, or send without.'
const NO_PICTURE_FILE = 'That is no picture the studio takes. Choose a PNG, JPEG or WebP.'

const isPicture = (file: File): boolean => PICTURE_TYPES.some((type) => type === file.type)

type Asked = {
  readonly make: () => Promise<EncodedScreenshot>
  readonly source: PictureSource
  /** What is said when nothing comes of it. */
  readonly failure: string
}

type Start = {
  /** A picture that its reporter brought before. */
  readonly chosen: Picture | null
  /** Hears of the picture that its reporter brought, or that it is there no more. */
  readonly onChosen: (picture: Picture | null) => void
  /** Whether it starts with a picture of the page, when none was brought. */
  readonly isOnOpen: boolean
  readonly take?: TakePictures | undefined
}

export const usePicture = ({ chosen, onChosen, isOnOpen, take = TAKE }: Start) => {
  const [state, setState] = useState<PictureState>(() =>
    chosen ? { is: 'there', picture: chosen } : isOnOpen ? { is: 'taking' } : { is: 'none' },
  )
  /** The picture as it stands, or as it is being taken; what comes of an earlier press is left aside. */
  const latest = useRef<Promise<Picture | null>>(Promise.resolve(chosen))

  const tellChosen = useRef(onChosen)
  useEffect(() => {
    tellChosen.current = onChosen
  }, [onChosen])
  const settle = useCallback(async ({ make, source, failure }: Asked): Promise<void> => {
    const taking = make().then(({ previewUrl }): Picture => ({ data: previewUrl, source }))
    const taken = taking.catch(() => null)
    latest.current = taken
    try {
      const picture = await taking
      if (latest.current !== taken) return
      setState({ is: 'there', picture })
      tellChosen.current(source === 'uploaded' ? picture : null)
    } catch (error) {
      if (latest.current !== taken) return
      telemetry.degraded('reports', 'a report has no picture', { error, source })
      setState({ is: 'failed', why: failure })
    }
  }, [])

  const ofPage = useCallback(
    (): Asked => ({
      make: async () => {
        // What was pressed shows its answer first; a picture takes the page a moment.
        await new Promise(requestAnimationFrame)
        return take.ofPage(document.body)
      },
      source: 'captured',
      failure: NO_PICTURE_OF_PAGE,
    }),
    [take],
  )

  const startsWithPage = useRef(chosen === null && isOnOpen)
  useEffect(() => {
    if (startsWithPage.current) void settle(ofPage())
    startsWithPage.current = false
  }, [settle, ofPage])

  const attach = (asked: Asked) => {
    setState({ is: 'taking' })
    void settle(asked)
  }

  return {
    state,
    /** Takes the page behind the form as it is seen now. */
    takePage: () => attach(ofPage()),
    takeFile: (file: File) =>
      attach({
        make: async () => {
          if (!isPicture(file)) throw new TypeError(`${file.type || 'no type'} is no picture`)
          return take.ofFile(file)
        },
        source: 'uploaded',
        failure: NO_PICTURE_FILE,
      }),
    remove: () => {
      latest.current = Promise.resolve(null)
      setState({ is: 'none' })
      onChosen(null)
    },
    /** What goes along, once the last one that was asked for is there. */
    ready: async (): Promise<Picture | null> => {
      let asked: Promise<Picture | null>
      let picture: Picture | null
      do {
        asked = latest.current
        // Another may be asked for while this one is on its way.
        picture = await asked
      } while (asked !== latest.current)
      return picture
    },
  }
}

export type PictureOfReport = ReturnType<typeof usePicture>

const ON_OPEN_KEY = 'studio.reports.picture-on-open'

/** Whether each report starts with a picture of the page: yes, until somebody says no on this device. */
export const usePictureOnOpen = () => {
  const [isOn, setOn] = useState(() => {
    try {
      return localStorage.getItem(ON_OPEN_KEY) !== 'no'
    } catch {
      // A browser that keeps nothing says so by throwing: then it is as it starts out.
      return true
    }
  })
  const choose = (next: boolean) => {
    setOn(next)
    try {
      localStorage.setItem(ON_OPEN_KEY, next ? 'yes' : 'no')
    } catch (error) {
      telemetry.transient('reports', 'this device does not remember the choice', { error })
    }
  }
  return [isOn, choose] as const
}
