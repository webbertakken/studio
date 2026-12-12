import { describe, expect, it } from 'vitest'
import { SvgDrawing, SvgTemperature } from './svgDrawing'

const DRAWING =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs>' +
  '<rect fill="url(#g)" width="10" height="10"/><use href="#g"/><text>on = off</text></svg>'

describe('SvgTemperature', () => {
  it('reads 0 to 1 and is greedy when absent (playground.md, SVG)', () => {
    expect(SvgTemperature.decode(undefined)).toEqual({ ok: true, value: 0 })
    expect(SvgTemperature.decode(0.6)).toEqual({ ok: true, value: 0.6 })
    expect(SvgTemperature.decode(1)).toEqual({ ok: true, value: 1 })
  })

  it.each([-0.1, 1.01, Number.NaN, '0.5', null])('refuses %s', (value) => {
    expect(SvgTemperature.decode(value).ok).toBe(false)
  })

  it('reads a form field, empty meaning absent', () => {
    expect(SvgTemperature.fromField(null)).toEqual({ ok: true, value: 0 })
    expect(SvgTemperature.fromField('')).toEqual({ ok: true, value: 0 })
    expect(SvgTemperature.fromField('0.3')).toEqual({ ok: true, value: 0.3 })
    expect(SvgTemperature.fromField('warm').ok).toBe(false)
  })
})

describe('SvgDrawing.refusal (studio-access.md, Upload hardening)', () => {
  it('passes a passive drawing, with or without an XML declaration', () => {
    expect(SvgDrawing.refusal(DRAWING)).toBeNull()
    expect(SvgDrawing.refusal(`\n<?xml version="1.0"?>\n${DRAWING}\n`)).toBeNull()
  })

  it.each(['', '<html></html>', '<svgx></svgx>', '<svg viewBox="0 0 1 1">', 'x <svg></svg>'])(
    'refuses %j as not one svg root',
    (text) => {
      expect(SvgDrawing.refusal(text)).toBe('not one <svg> root')
    },
  )

  it.each([
    ['<script>alert(1)</script>', 'a script element'],
    ['<SCRIPT src=x></SCRIPT>', 'a script element'],
    ['<foreignObject><p/></foreignObject>', 'a foreignObject element'],
    ['<a href="javascript:alert(1)"/>', 'a javascript: URL'],
    ['<rect onload="x()"/>', 'an event handler attribute'],
    ["<rect\nonClick = 'x()'/>", 'an event handler attribute'],
    ['<image href="https://x.invalid/a.png"/>', 'a reference outside the file'],
    ["<use xlink:href='other.svg#a'/>", 'a reference outside the file'],
  ])('refuses %j as active content', (inner, what) => {
    expect(SvgDrawing.refusal(`<svg>${inner}</svg>`)).toBe(`holds ${what}`)
  })
})
