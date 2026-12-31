import { afterEach, describe, expect, it, vi } from 'vitest'
import { embedStylePictures } from './captureStylePictures'

const PAPER = 'https://files.studio.test/assets/paper.avif'
const SHADOW = 'https://files.studio.test/assets/shadow.avif'

/** The image the capture library makes: its stylesheet before the copied page. */
const imageWith = (css: string): SVGSVGElement => {
  const image = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const sheet = document.createElement('style')
  sheet.textContent = css
  image.append(sheet)
  return image
}
const rulesOf = (image: SVGSVGElement) => image.querySelector('style')?.textContent
const reads = vi.fn<(address: string) => Promise<string | false>>(
  async (address) => `data:image/avif;base64,${address.split('/').at(-1)}`,
)

describe('embedStylePictures', () => {
  afterEach(() => reads.mockClear())

  it("puts the pictures of ::before and ::after into the copy's stylesheet, each read once", async () => {
    const image = imageWith(
      `.a::after { background-image: url("${PAPER}"), linear-gradient(red, blue); }
.b::before { mask-image: url(${SHADOW}); }
.c::after { background-image: url('${PAPER}'); }`,
    )

    await embedStylePictures(image, reads)

    expect(rulesOf(image)).toBe(
      `.a::after { background-image: url("data:image/avif;base64,paper.avif"), linear-gradient(red, blue); }
.b::before { mask-image: url("data:image/avif;base64,shadow.avif"); }
.c::after { background-image: url("data:image/avif;base64,paper.avif"); }`,
    )
    expect(reads.mock.calls).toEqual([[PAPER], [SHADOW]])
  })

  it('leaves what the copy holds already: a font, a drawn mark, a filter of its own', async () => {
    const css = `@font-face { src: url("data:font/woff2;base64,AAAA") }
.a::before { background-image: url("data:image/svg+xml,%3Crect filter='url(%23grain)'/%3E"); filter: url("#soft"); }`
    const image = imageWith(css)

    await embedStylePictures(image, reads)

    expect(rulesOf(image)).toBe(css)
    expect(reads).not.toHaveBeenCalled()
  })

  it('leaves the address of a picture that does not come, and draws the others', async () => {
    const image = imageWith(
      `.a::after { background-image: url("${PAPER}"); } .b::after { background-image: url("${SHADOW}"); }`,
    )
    reads.mockResolvedValueOnce(false)

    await embedStylePictures(image, reads)

    expect(rulesOf(image)).toBe(
      `.a::after { background-image: url("${PAPER}"); } .b::after { background-image: url("data:image/avif;base64,shadow.avif"); }`,
    )
  })
})
