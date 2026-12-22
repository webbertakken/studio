// A picture for a song that has none (information-architecture.md, Make: Music): older than the drawn covers, or its
// own did not draw. It is drawn on the studio's machines like any picture; the song shows it once it is there.
import { ImagePlus } from 'lucide-react'
import { useState } from 'react'
import { type ApiResult, commandApi } from '../../../client/api'
import { Pill } from '../../../design/controls'

/** Asks for the picture of the song `songId`. */
export type DrawSongPicture = (songId: string) => Promise<ApiResult<unknown>>

export const drawSongPicture: DrawSongPicture = (songId) =>
  commandApi(`/music/jobs/${encodeURIComponent(songId)}/cover`, { method: 'POST' })

export const DrawSongPictureButton = ({
  songId,
  draw = drawSongPicture,
}: {
  songId: string
  draw?: DrawSongPicture | undefined
}) => {
  const [asked, setAsked] = useState<'no' | 'asking' | 'drawing'>('no')
  const [refusal, setRefusal] = useState<string | null>(null)
  const ask = async () => {
    setAsked('asking')
    setRefusal(null)
    const result = await draw(songId)
    setAsked(result.ok ? 'drawing' : 'no')
    if (!result.ok) setRefusal(result.error.error)
  }
  return (
    <>
      {asked === 'drawing' ? null : (
        <Pill
          variant="secondary"
          icon={ImagePlus}
          disabled={asked === 'asking'}
          onClick={() => void ask()}
        >
          Draw its picture
        </Pill>
      )}
      <output className="quiet">
        {asked === 'drawing' ? 'Its picture is being drawn' : refusal}
      </output>
    </>
  )
}
