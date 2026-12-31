// Rules: docs/specs/012-reports/reports.md, What goes along; What never goes along.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inView, thingsInView } from '../../../client/inView'
import { browserInWords, collectFacts } from './facts'

const told = () => new Map(collectFacts().context)

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: fine)' }))
})
afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

describe('what goes along with a report', () => {
  it('names the game by its id, and the tab and the moment that stand open', () => {
    history.replaceState(null, '', '/audition/x7Kq2?tab=music&moment=bell')
    expect(collectFacts().page).toBe('/audition/x7Kq2?tab=music&moment=bell')
    document.body.innerHTML =
      '<div data-in-view="Moment bell"><b role="tab" aria-selected="true">Music <small>1 / 2</small></b></div>'
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 9, 9))
    expect(Object.fromEntries(told())).toMatchObject({
      Game: 'x7Kq2',
      Tab: 'Music',
      Moment: 'bell',
    })
  })

  it('names the dialog on top, and never its own form', () => {
    document.body.innerHTML =
      '<dialog open><button data-dialog="Who may open this game"></button></dialog><dialog open data-report-form></dialog>'
    expect(told().get('Dialog')).toBe('Who may open this game')
  })

  it('never tells the heading of a dialog, which can be a prompt or the name of something private', () => {
    document.body.innerHTML =
      '<dialog open aria-labelledby="t"><h2 id="t">My secret harbour</h2></dialog>'
    expect(told().get('Dialog')).toBe('one without a name')
  })

  it('has the release of the page, or none that is no release', () => {
    document.head.innerHTML = '<meta name="studio-release" content="596d974">'
    expect(collectFacts().version).toBe('596d974')
    document.head.innerHTML = ''
    expect(collectFacts().version).toBeUndefined()
  })

  it('leaves out what was typed elsewhere', () => {
    history.replaceState(null, '', '/library?words=my+secret+plan')
    document.body.innerHTML = '<input value="hunter2">'
    const all = JSON.stringify(collectFacts())
    expect(all).not.toContain('secret')
    expect(all).not.toContain('hunter2')
  })

  it('tells how the page is seen', () => {
    expect(Object.fromEntries(told())).toMatchObject({
      Viewport: '1024 x 768 @ 1x',
      Pointer: 'mouse',
      'Shown as': 'a tab of the browser',
      Connection: 'online',
      Language: 'en-US',
      'Open for': 'less than a minute',
    })
  })
})

describe('the things in view', () => {
  it('are those on the screen, once each, by what they are', () => {
    document.body.innerHTML = '<i></i><i></i><i></i><i></i>'
    const rows = [...document.querySelectorAll('i')]
    const things = [inView('Job', 'j1'), inView('Job', 'j2'), inView('Job', 'j1')]
    for (const [at, thing] of [...things, inView('Machine', 'm 1')].entries())
      for (const [name, value] of Object.entries(thing)) rows[at]?.setAttribute(name, value)
    expect(thingsInView(document, (row) => row !== rows[1])).toEqual(
      new Map([
        ['Job', ['j1']],
        ['Machine', ['m 1']],
      ]),
    )
  })
})

describe('a browser in words', () => {
  it.each([
    [
      'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Mobile Safari/537.36',
      'Chrome 153 on Android',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1',
      'Safari 19.1 on iOS',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36 Edg/153.0.0.0',
      'Edge 153 on Windows',
    ],
    ['curl/8', 'Unknown browser on an unknown system'],
  ])('%s', (agent, words) => {
    expect(browserInWords(agent)).toBe(words)
  })
})
