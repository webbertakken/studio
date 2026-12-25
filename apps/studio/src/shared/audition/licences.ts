import { MUSIC_MODEL_ID } from '../types/music'

/** Under which licence what a model made may be used; a sound goes into a game with its licence beside it. */
const LICENCES: Readonly<Record<string, string>> = {
  'stable-audio-3-small-sfx':
    'Stability AI Community License, https://stability.ai/community-license-agreement',
  [MUSIC_MODEL_ID]:
    'ACE Music v1 Flash Community License; whoever plays its music in a product shows "ACE Music", linked to https://acemusic.ai',
}

export const licenceOf = (model: string): string | null => LICENCES[model] ?? null
