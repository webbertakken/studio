// Small files that begin as their medium does, for tests that store one: `text` tells two apart.
const bytesOf = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer

export const webpOf = (text = ''): ArrayBuffer => bytesOf(`RIFF0000WEBP${text}`)

export const mp3Of = (text = ''): ArrayBuffer => bytesOf(`ID3${text}`)

export const wavOf = (text = ''): ArrayBuffer => bytesOf(`RIFF0000WAVE${text}`)
