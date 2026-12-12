import { describe, expect, it } from 'vitest'
import {
  MUSIC_PROMPT_LIMITS,
  checkMusicPromptDraft,
  decodeMusicPromptAnswer,
  decodeMusicPromptRevisionsAnswer,
  decodeMusicPromptsAnswer,
  musicPromptChanged,
  type MusicPromptDraft,
} from './musicPrompt'

const DRAFT: MusicPromptDraft = {
  title: 'Poker Lounge',
  use: 'lobby',
  style: 'instrumental, no vocals, lounge jazz, 92 BPM',
  lyrics: '[Instrumental]\n[Intro]\n[End]',
  exclude: 'vocals, choir',
  notes: 'warm and calm',
}

describe('checkMusicPromptDraft', () => {
  it('accepts a draft within every limit, trimmed, with its track name', () => {
    const checked = checkMusicPromptDraft({
      ...DRAFT,
      title: '  Poker Lounge ',
      style: ` ${DRAFT.style} `,
    })

    expect(checked).toEqual({ ok: true, value: { ...DRAFT, trackName: 'poker-lounge' } })
  })

  it('fills the optional Suno fields with empty text', () => {
    const checked = checkMusicPromptDraft({ title: 'A', use: 'match', style: 'jazz' })

    expect(checked).toEqual({
      ok: true,
      value: {
        title: 'A',
        use: 'match',
        style: 'jazz',
        lyrics: '',
        exclude: '',
        notes: '',
        trackName: 'a',
      },
    })
  })

  it.each([
    ['title', ''],
    ['style', '   '],
  ] as const)('refuses an empty %s', (field, value) => {
    expect(checkMusicPromptDraft({ ...DRAFT, [field]: value })).toEqual({
      ok: false,
      reason: `${field} is required`,
    })
  })

  it.each(Object.entries(MUSIC_PROMPT_LIMITS))(
    'refuses a %s over %i characters, never cuts it',
    (field, limit) => {
      const checked = checkMusicPromptDraft({ ...DRAFT, [field]: 'x'.repeat(limit + 1) })

      expect(checked).toEqual({ ok: false, reason: `${field} is over ${limit} characters` })
    },
  )

  it('takes Suno v6 limits, with the title kept to the API 80', () => {
    expect(MUSIC_PROMPT_LIMITS).toEqual({
      title: 80,
      style: 1000,
      lyrics: 5000,
      exclude: 1000,
      notes: 1000,
    })
  })

  it.each(['A/B', 'Night: one', 'Why?', 'Say "hi"', 'a|b', 'tab\there'])(
    'refuses a title a file cannot carry: %s',
    (title) => {
      expect(checkMusicPromptDraft({ ...DRAFT, title })).toEqual({
        ok: false,
        reason: 'title cannot hold / \\ : * ? " < > | or control characters',
      })
    },
  )

  it('refuses a title with no letters or digits, since it names no track', () => {
    expect(checkMusicPromptDraft({ ...DRAFT, title: '---' })).toEqual({
      ok: false,
      reason: 'title needs a letter or digit',
    })
  })

  it('refuses a use other than lobby, match or tension', () => {
    expect(checkMusicPromptDraft({ ...DRAFT, use: 'credits' })).toEqual({
      ok: false,
      reason: 'use is lobby, match or tension',
    })
  })
})

describe('musicPromptChanged', () => {
  it('sees no change when every field is equal', () => {
    expect(musicPromptChanged(DRAFT, { ...DRAFT })).toBe(false)
  })

  it.each(['title', 'use', 'style', 'lyrics', 'exclude', 'notes'] as const)(
    'sees a changed %s',
    (field) => {
      expect(
        musicPromptChanged(DRAFT, { ...DRAFT, [field]: field === 'use' ? 'match' : 'other' }),
      ).toBe(true)
    },
  )
})

describe('decodeMusicPromptsAnswer', () => {
  const stored = {
    ...DRAFT,
    trackName: 'poker-lounge',
    id: 'p1',
    game: 'poker',
    revision: 2,
    status: 'copied',
    statusRevision: 1,
    updatedAt: '2026-10-17 20:00:00',
    updatedBy: 'Webber',
  }

  it('reads a list of stored prompts', () => {
    expect(decodeMusicPromptsAnswer({ prompts: [stored] })).toEqual({
      ok: true,
      value: { prompts: [stored] },
    })
  })

  it('refuses a prompt with a status the page does not know', () => {
    expect(decodeMusicPromptsAnswer({ prompts: [{ ...stored, status: 'lost' }] }).ok).toBe(false)
  })

  it('reads an edit answer and a revision list', () => {
    expect(decodeMusicPromptAnswer({ prompt: stored, changed: true }).ok).toBe(true)
    expect(
      decodeMusicPromptRevisionsAnswer({
        revisions: [
          { ...DRAFT, revision: 1, actorLabel: 'agent-cli', createdAt: '2026-10-17 19:00:00' },
        ],
      }).ok,
    ).toBe(true)
  })
})
