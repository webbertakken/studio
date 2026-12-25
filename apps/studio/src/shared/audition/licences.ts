/** Under which licence what a model made may be used; a sound goes into a game with its licence beside it. */
const LICENCES: Readonly<Record<string, string>> = {
  'stable-audio-3-small-sfx':
    'Stability AI Community License, https://stability.ai/community-license-agreement',
}

export const licenceOf = (model: string): string | null => LICENCES[model] ?? null
