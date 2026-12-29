// The player at the bottom (information-architecture.md, Audio player): the song playing, pinned under every page so it
// keeps playing while the maker moves on; Previous, Play or Pause, Next, the scrubber, the time, the studio's volume,
// Autoplay (the next song follows when one ends) and Close. Absent until a song is played.
import { Pause, Play, Repeat, SkipBack, SkipForward, X } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { StateWord } from '../controls'
import { nowPlaying as studioNowPlaying, type NowPlayingStore } from './nowPlaying'
import {
  applyVolume,
  claimSound,
  clockWords,
  releaseSound,
  Scrubber,
  useVolume,
  VolumeControl,
} from './parts'
import { studioVolume, type VolumeStore } from './volume'

const IconButton = ({
  label,
  icon: Icon,
  isAtEnd = false,
  onClick,
  primary = false,
}: {
  label: string
  icon: typeof Play
  /** Nothing further that way: it keeps the focus of whoever walked here by keyboard, and does nothing. */
  isAtEnd?: boolean
  onClick: () => void
  primary?: boolean
}) => (
  <button
    type="button"
    className="player-icon"
    data-primary={primary || undefined}
    aria-label={label}
    aria-disabled={isAtEnd || undefined}
    onClick={isAtEnd ? undefined : onClick}
  >
    <Icon aria-hidden="true" />
  </button>
)

/** Media keys and the system's now-playing panel drive the bar too, where the browser has them. */
const useMediaSession = (store: NowPlayingStore, title: string | null) => {
  useEffect(() => {
    const session = typeof navigator === 'undefined' ? undefined : navigator.mediaSession
    if (!session || title === null) return () => {}
    session.metadata = typeof MediaMetadata === 'undefined' ? null : new MediaMetadata({ title })
    const handlers: Array<[MediaSessionAction, () => void]> = [
      ['play', () => store.heard(true)],
      ['pause', () => store.heard(false)],
      ['nexttrack', store.next],
      ['previoustrack', store.previous],
    ]
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler)
      } catch {
        // An action this browser does not offer.
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null)
        } catch {
          // Already gone.
        }
      }
    }
  }, [store, title])
}

export const NowPlayingBar = ({
  store = studioNowPlaying,
  volume = studioVolume,
}: {
  store?: NowPlayingStore
  volume?: VolumeStore
}) => {
  const now = useSyncExternalStore(store.subscribe, store.read, store.read)
  const audio = useRef<HTMLAudioElement>(null)
  const [position, setPosition] = useState(0)
  const [length, setLength] = useState(Number.NaN)
  const [failed, setFailed] = useState(false)
  const { level, muted } = useVolume(volume)
  const track = now.current
  useMediaSession(store, track?.title ?? null)

  useEffect(() => applyVolume(audio.current, level, muted), [level, muted])

  // The element does what the store says: a new song loads from its start, and plays or pauses as asked.
  useEffect(() => {
    const element = audio.current
    if (!element || !track) return
    if (now.playing && element.paused) {
      claimSound(element)
      setFailed(false)
      void element.play().catch(() => {
        setFailed(true)
        store.heard(false)
      })
    } else if (!now.playing && !element.paused) element.pause()
  }, [now.playing, track, store])

  useEffect(() => {
    const element = audio.current
    return () => {
      element?.pause()
      releaseSound(element)
    }
  }, [])

  if (!track) return null
  return (
    <section className="now-playing" aria-label="Now playing">
      <audio
        ref={audio}
        src={track.src}
        preload="auto"
        onPlay={() => store.heard(true)}
        onPause={(event) => {
          // Loading the next song pauses the element by itself, often after it was told to play: only a pause
          // that still holds is the maker's, another player's or a media key's.
          const element = event.currentTarget
          if (element.paused && !element.ended) store.heard(false)
        }}
        onEnded={store.ended}
        onEmptied={() => {
          // The next song is loading: its clock starts over.
          setPosition(0)
          setLength(Number.NaN)
          setFailed(false)
        }}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => setLength(event.currentTarget.duration)}
        onDurationChange={(event) => setLength(event.currentTarget.duration)}
        onError={() => {
          setFailed(true)
          store.heard(false)
        }}
      >
        <track kind="captions" label={track.title} />
      </audio>
      <div className="now-playing-words">
        {track.cover ? <img className="now-playing-cover" src={track.cover} alt="" /> : null}
        <div className="now-playing-text">
          <p className="now-playing-title">{track.title}</p>
          {failed ? (
            <p className="type-label">
              <StateWord state="failed">Cannot play</StateWord>
            </p>
          ) : track.detail ? (
            <p className="quiet type-label now-playing-detail">{track.detail}</p>
          ) : null}
        </div>
      </div>
      <div className="now-playing-buttons">
        <span className="now-playing-previous">
          <IconButton
            label="Previous song"
            icon={SkipBack}
            isAtEnd={!now.hasPrevious}
            onClick={store.previous}
          />
        </span>
        <IconButton
          label={now.playing ? `Pause ${track.title}` : `Play ${track.title}`}
          icon={now.playing ? Pause : Play}
          primary
          onClick={store.toggle}
        />
        <IconButton
          label="Next song"
          icon={SkipForward}
          isAtEnd={!now.hasNext}
          onClick={store.next}
        />
      </div>
      <div className="now-playing-track">
        <Scrubber
          title={track.title}
          position={position}
          length={length}
          onSeek={(at) => {
            if (audio.current) audio.current.currentTime = at
            setPosition(at)
          }}
        />
        <span className="player-time type-label">
          {clockWords(position)} / {clockWords(length)}
        </span>
      </div>
      <div className="now-playing-more">
        <VolumeControl volume={volume} title={track.title} />
        <button
          type="button"
          className="player-icon"
          aria-label="Autoplay"
          aria-pressed={now.autoplay}
          title={now.autoplay ? 'Autoplay: the next song follows' : 'Autoplay off'}
          onClick={() => store.setAutoplay(!now.autoplay)}
        >
          <Repeat aria-hidden="true" />
        </button>
        <IconButton label="Close the player" icon={X} onClick={store.close} />
      </div>
    </section>
  )
}
