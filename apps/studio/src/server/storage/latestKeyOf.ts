import { retryTransientR2Op } from './retryTransientR2Op'

/** The key of an asset folder's newest file, `<folder>/latest.<ext>`, whatever its extension; null when it has none. */
export const latestKeyOf = async (bucket: R2Bucket, folder: string): Promise<string | null> => {
  const listed = await retryTransientR2Op(() => bucket.list({ prefix: `${folder}/latest.` }), {
    label: `list ${folder}`,
  })
  return listed.objects[0]?.key ?? null
}
