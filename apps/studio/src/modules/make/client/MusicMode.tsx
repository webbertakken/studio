import { Music2 } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ApiResult } from '../../../client/api'
import { nowPlaying, type NowPlayingStore } from '../../../design/audio/nowPlaying'
import { Chip, Composer, type ComposerRefusal, SectionHeading } from '../../../design/controls'
import { useKept } from '../../../design/kept'
import type { MusicModel } from '../../../shared/music/songs'
import type { ParameterValue } from '../../../shared/types/modelParameters'
import { ACE_MUSIC_ATTRIBUTION } from '../../../shared/types/music'
import { type AudioApi, type Song, songPathOf } from './audioApi'
// Make's Music mode (information-architecture.md, Make: Music): the composer describes the next song; under it the
// songs run as rows, newest first, each with Play, its plan and what can be made from it. With a music model on the studio's
// machines every option of the model is one disclosure away, each with its default; without one, Suno takes words.
import type { DefaultHolder } from './parameterControls'
import { SongComposer } from './songComposer'
import { SONG_EXAMPLES, SongDraft } from './songDraft'
import { planWords, songName, SongRow } from './songRows'
import { songDraft, sunoWords } from './words'

/** How often a running song is asked for news. */
export const SONG_POLL_MS = 5000

/** Asks for news of every running song on a beat, and keeps each landed Suno song in the studio once. */
export const useSongNews = (
  songs: ReadonlyArray<Song>,
  api: Pick<AudioApi, 'pollSong' | 'keepSong'>,
  onNews: () => Promise<void>,
): void => {
  const running = songs.filter((song) => song.status === 'pending' || song.status === 'processing')
  const unkept = songs.filter((song) => song.status === 'done' && !song.assetKey)
  const runningIds = running.map((song) => song.id).join(',')
  const unkeptIds = unkept.map((song) => song.id).join(',')
  useEffect(() => {
    if (runningIds === '') return () => {}
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      void Promise.all(runningIds.split(',').map((id) => api.pollSong(id))).then(onNews)
    }
    const timer = setInterval(ask, SONG_POLL_MS)
    return () => clearInterval(timer)
  }, [runningIds, api, onNews])
  useEffect(() => {
    if (unkeptIds === '') return
    void Promise.all(unkeptIds.split(',').map((id) => api.keepSong(id))).then(onNews)
  }, [unkeptIds, api, onNews])
}

const refusalOf = (result: ApiResult<unknown>): ComposerRefusal | undefined =>
  result.ok ? undefined : { message: result.error.error }

const Examples = ({ onPick }: { onPick: (index: number) => void }) => (
  <fieldset className="song-examples">
    <legend className="quiet type-label">Start from</legend>
    {SONG_EXAMPLES.map((example, index) => (
      <button key={example.name} type="button" className="song-tag" onClick={() => onPick(index)}>
        {example.name}
      </button>
    ))}
  </fieldset>
)

const Attribution = () => (
  <p className="song-credit quiet type-label">
    Songs are made with{' '}
    <a href={ACE_MUSIC_ATTRIBUTION.url} target="_blank" rel="noreferrer">
      {ACE_MUSIC_ATTRIBUTION.name}
    </a>{' '}
    on the studio&apos;s machines.
  </p>
)

/** Suno's composer: words and Instrumental, for a studio with its key and no music model. */
const SunoComposer = ({
  api,
  onStarted,
}: {
  api: Pick<AudioApi, 'makeSong'>
  onStarted: () => Promise<void>
}) => {
  const [instrumental, setInstrumental] = useState(false)
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  return (
    <Composer
      words={sunoWords}
      placeholder="Describe a song"
      action="Make a song"
      meta="a few minutes"
      refusal={refusal}
      onSubmit={async (prompt) => {
        const result = await api.makeSong(prompt, instrumental)
        setRefusal(refusalOf(result))
        if (result.ok) await onStarted()
        return result.ok
      }}
      chips={
        <Chip
          icon={Music2}
          aria-pressed={instrumental ? 'true' : 'false'}
          onClick={() => setInstrumental((value) => !value)}
        >
          Instrumental
        </Chip>
      }
    />
  )
}

export const MusicMode = ({
  songs,
  models,
  api,
  onStarted,
  now,
  player = nowPlaying,
}: {
  songs: ReadonlyArray<Song>
  models: ReadonlyArray<MusicModel>
  api: AudioApi
  onStarted: () => Promise<void>
  now: Date
  /** The player at the bottom the songs play in. */
  player?: NowPlayingStore
}) => {
  useSongNews(songs, api, onStarted)
  const playingNow = useSyncExternalStore(player.subscribe, player.read, player.read)
  // The landed songs, in the order they are listed: what Play hands the player, the rest following in turn.
  const tracks = songs.flatMap((song) => {
    const src = songPathOf(song)
    return src === null
      ? []
      : [
          {
            id: song.id,
            src,
            title: songName(song),
            detail: planWords(song.plan).join(' · '),
            cover: song.coverPath,
          },
        ]
  })
  const play = (song: Song) => {
    if (playingNow.current?.id === song.id) {
      player.toggle()
      return
    }
    player.play(
      tracks,
      tracks.findIndex((track) => track.id === song.id),
    )
  }
  const [draft, setDraft] = useKept(songDraft)
  // A song in the list that fills the composer remounts it, so it opens on what that song set.
  const [fills, setFills] = useState(0)
  const captionRef = useRef<HTMLTextAreaElement>(null)
  const [rowRefusal, setRowRefusal] = useState<string | null>(null)
  const model = models[0]
  const compose = async (body: Record<string, unknown>) => {
    const result = await api.composeSongs(body)
    if (result.ok) await onStarted()
    return refusalOf(result)
  }
  const setDefault = async (
    modelId: string,
    key: string,
    value: ParameterValue | null,
    holder: DefaultHolder,
  ) => {
    const result = await api.setParameterDefault(modelId, key, value, holder)
    if (!result.ok) return result.error.error
    await onStarted()
    return null
  }
  const fill = (next: SongDraft) => {
    setDraft(next)
    setFills((count) => count + 1)
    // After the remount: the description of the new composer.
    requestAnimationFrame(() => {
      captionRef.current?.focus()
      captionRef.current?.scrollIntoView({ block: 'center' })
    })
  }
  const again = async (song: Song) => {
    if (!model) return
    const request = SongDraft.request(
      { ...SongDraft.fromSong(song), seed: '', variations: 1 },
      models.find((candidate) => candidate.id === song.model) ?? model,
    )
    if (!request.ok) {
      setRowRefusal(request.message)
      return
    }
    const refused = await compose(request.body)
    setRowRefusal(refused?.message ?? null)
  }
  const drawPicture = async (song: Song) => {
    const result = await api.drawPicture(song.id)
    setRowRefusal(result.ok ? null : result.error.error)
    if (result.ok) await onStarted()
  }
  return (
    <div className="make">
      <div className="make-composer">
        {model ? (
          <>
            <SongComposer
              key={fills}
              draft={draft}
              models={models}
              captionRef={captionRef}
              onDraft={setDraft}
              onCompose={compose}
              onSetDefault={setDefault}
            />
            {draft.caption.trim() === '' && draft.coverOf === null ? (
              <Examples
                onPick={(index) => {
                  const example = SONG_EXAMPLES[index]
                  if (!example) return
                  fill({
                    ...draft,
                    caption: example.caption,
                    lyrics: example.lyrics,
                    instrumental: example.lyrics === '',
                  })
                }}
              />
            ) : null}
            <Attribution />
          </>
        ) : (
          <SunoComposer api={api} onStarted={onStarted} />
        )}
      </div>
      <section className="stage" aria-labelledby="music-title">
        <SectionHeading id="music-title">Your songs</SectionHeading>
        {rowRefusal ? <output className="composer-refusal">{rowRefusal}</output> : null}
        {songs.length === 0 ? (
          <p className="empty-line">
            {model
              ? 'Nothing yet. Describe its style, voice and instruments above, add lyrics for a sung song, or start from an example.'
              : 'Nothing yet. Describe its mood, its instruments and where it plays.'}
          </p>
        ) : (
          <ol className="takes" aria-label="Songs">
            {songs.map((song) => (
              <SongRow
                key={song.id}
                song={song}
                now={now}
                onAgain={(picked) => void again(picked)}
                onReuse={(picked) => fill(SongDraft.fromSong(picked))}
                onCover={(picked) => {
                  const cover = SongDraft.coverOf(picked)
                  if (cover) fill(cover)
                }}
                onDraw={(picked) => void drawPicture(picked)}
                playing={playingNow.current?.id === song.id ? playingNow.playing : null}
                onPlay={play}
              />
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}
