// Rules: information-architecture.md (Make: Music: titles and covers).
import { describe, expect, it } from 'vitest'
import { answerExcerpt, SongWords } from './songWords'

const song = { caption: 'Upbeat indie pop, bright female vocal, jangly guitars', lyrics: '' }

describe('a song\u2019s words', () => {
  it('asks the model for a three-word title and a cover prompt, with the description and the lyrics', () => {
    const messages = SongWords.messages({ ...song, title: null, lyrics: '[Verse]\nGolden light' })
    expect(messages[0]?.role).toBe('system')
    expect(messages[0]?.content).toContain('exactly three words')
    expect(messages[0]?.content).toContain('no text')
    expect(messages[0]?.content).toContain('never a record, sleeve, cover')
    expect(messages[1]?.content).toContain(song.caption)
    expect(messages[1]?.content).toContain('Golden light')
  })

  it('tells the model the title the maker gave, so the cover fits it', () => {
    const messages = SongWords.messages({ ...song, title: 'Harbour Lights' })
    expect(messages[1]?.content).toContain('Title: Harbour Lights')
    expect(messages[0]?.content).toContain('keep the title')
  })

  it('reads a title of three words and a prompt from the model\u2019s answer, past its thinking', () => {
    const answer = {
      response:
        '<think>let me think</think>```json\n{"title": "Golden Harbour Nights.", "imagePrompt": "A harbour at dusk, warm light, painterly"}\n```',
    }
    expect(SongWords.read(answer)).toEqual({
      title: 'Golden Harbour Nights',
      imagePrompt: 'A harbour at dusk, warm light, painterly',
    })
  })

  it('cuts a longer title to its first three words and refuses a shorter one or no prompt', () => {
    expect(
      SongWords.read({ response: '{"title": "Neon Rain Over Tokyo", "imagePrompt": "rain"}' })
        ?.title,
    ).toBe('Neon Rain Over')
    expect(SongWords.read({ response: '{"title": "Neon", "imagePrompt": "rain"}' })).toBeNull()
    expect(SongWords.read({ response: '{"title": "Neon Rain Falls"}' })).toBeNull()
    expect(SongWords.read({ response: 'no json here' })).toBeNull()
  })

  it('names a song by its description when the model cannot: three words in title case', () => {
    expect(SongWords.fallbackTitle(song.caption)).toBe('Upbeat Indie Pop')
    expect(SongWords.fallbackTitle('  lo-fi, piano!  ')).toBe('Lo-fi Piano')
    expect(SongWords.fallbackTitle('a song about the sea and the stars')).toBe('Song About Sea')
    expect(SongWords.fallbackTitle('...')).toBe('Untitled Song')
  })

  it('draws a cover from the description when the model cannot: a painting, never a sleeve or letters', () => {
    const prompt = SongWords.fallbackPrompt(song.caption)
    expect(prompt).toContain(song.caption)
    expect(prompt).toContain('No text')
    expect(prompt).toContain('not a record, sleeve or poster')
    expect(prompt).not.toContain('album cover')
  })

  it('keeps a given title as it was typed, trimmed', () => {
    expect(SongWords.givenTitle('  Harbour   Lights ')).toBe('Harbour Lights')
    expect(SongWords.givenTitle('   ')).toBeNull()
    expect(SongWords.givenTitle(undefined)).toBeNull()
  })
})

describe('an answer in another spelling', () => {
  it('reads the prompt under image_prompt or prompt too', () => {
    expect(
      SongWords.read({ response: '{"title": "Velvet Midnight Rain", "image_prompt": "rain"}' }),
    ).toEqual({ title: 'Velvet Midnight Rain', imagePrompt: 'rain' })
    expect(
      SongWords.read({ response: '{"title": "Velvet Midnight Rain", "prompt": "rain"}' })
        ?.imagePrompt,
    ).toBe('rain')
  })

  it('shows the start of an answer that did not read', () => {
    expect(answerExcerpt({ response: '  {"name":\n "Noir"}  ' })).toBe('{"name": "Noir"}')
  })
})
