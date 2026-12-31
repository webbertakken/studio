/**
 * The pictures of `::before` and `::after` in the capture's copy (docs/specs/012-reports/reports.md, The picture,
 *). The capture library embeds an element's own pictures, and writes what a pseudo-element draws to the copy's
 * stylesheet with the picture's address as it is. The copy is an image, which loads nothing, so Capitalism's deeds came
 * without their paper and Four in a Row without its cabinet.
 */
import { readCaptureImage } from './captureImages'

/** A picture's address in a stylesheet; what the copy holds itself (`data:`, the id of a part) is none. */
const PICTURE_ADDRESS = /url\((["']?)(?!data:|#|%23)([^"')]+)\1\)/g

const addressesIn = (css: string): string[] =>
  [...css.matchAll(PICTURE_ADDRESS)].flatMap(([, , address]) => address ?? [])

/** Put every picture that a stylesheet of the image names into that stylesheet; one that does not come stays named. */
export async function embedStylePictures(
  image: SVGSVGElement,
  read: (address: string) => Promise<string | false> = (address) => readCaptureImage(address),
): Promise<void> {
  const sheets = [...image.querySelectorAll('style')]
  const addresses = new Set(sheets.flatMap((sheet) => addressesIn(sheet.textContent)))
  const pictures = new Map(
    await Promise.all(
      [...addresses].map(async (address) => [address, await read(address)] as const),
    ),
  )
  for (const sheet of sheets) {
    if (addressesIn(sheet.textContent).length === 0) continue
    sheet.textContent = sheet.textContent.replace(
      PICTURE_ADDRESS,
      (named, _quote, address: string) => {
        const picture = pictures.get(address)
        return picture ? `url("${picture}")` : named
      },
    )
  }
}
