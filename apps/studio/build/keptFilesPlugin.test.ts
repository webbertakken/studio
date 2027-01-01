// Rules: docs/specs/003-system-architecture/architecture.md, What a browser keeps.
import { describe, expect, it } from 'vitest'
import { keptFiles } from './keptFilesPlugin'

describe('the files a browser keeps', () => {
  it('are those of this build, each by its name', () => {
    expect(keptFiles(['assets/index-BknB3Rj6.js', 'assets/mona-sans-DK-4eQ1f.woff2'])).toBe(
      [
        '/assets/index-BknB3Rj6.js',
        '  Cache-Control: public, max-age=31536000, immutable',
        '/assets/mona-sans-DK-4eQ1f.woff2',
        '  Cache-Control: public, max-age=31536000, immutable',
        '',
      ].join('\n'),
    )
  })

  it('leave out the page, which names the files of the newest release', () => {
    expect(keptFiles(['index.html', 'assets/index-BknB3Rj6.js'])).not.toContain('index.html')
  })
})
