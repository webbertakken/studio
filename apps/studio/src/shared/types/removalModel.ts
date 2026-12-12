// Removal models for an edit by shape (scope.md, Make); ported from minis (plan 0293).
/**
 * Find the Differences — removal models. The studio registry ids of the engines that erase a
 * difference, and what each needs from the author. Shared by the studio worker (task building),
 * the editor (region form) and the publish gate (approved provenance).
 */

const LAMA = 'lama-removal'
const FLUX_2_KLEIN = 'flux2-klein-4b-removal'
const FLUX_3_IMAGE = 'flux-3-image'
const QWEN_IMAGE_EDIT = 'qwen-image-edit'
const QWEN_IMAGE_EDIT_2511 = 'qwen-image-edit-2511'

/** Mask-free instruction editors: the region must name the object and they get the reference, no mask. */
const REQUIRES_OBJECT_NAME: ReadonlyArray<string> = [
  FLUX_2_KLEIN,
  QWEN_IMAGE_EDIT,
  QWEN_IMAGE_EDIT_2511,
]

/**
 * Seeded candidates one generate of a shape queues with the generative remover: a 4-step distilled
 * model differs from seed to seed, so the author picks the best of several by eye (FTD decision
 * D13; every gain of best-of-8 landed by the fourth seed, plan 0189 phase 1).
 */
const GENERATIVE_CANDIDATES = 4

export const RemovalModel = {
  /** LaMa: masked background reconstruction (Apache-2.0, CPU-fast). */
  lama: LAMA,
  /**
   * FLUX.2 klein 4B: mask-free generative edit by the object's name, clipped to the region by the
   * studio (Apache-2.0), run best-of-`GENERATIVE_CANDIDATES`.
   */
  flux2Klein: FLUX_2_KLEIN,
  /**
   * FLUX 3 Image (BFL API): a boxed edit made outside the studio and imported as finished variants.
   * Only the changed pixels inside each difference box are composited, which the publish leak check
   * measures like any removal.
   */
  flux3Image: FLUX_3_IMAGE,
  GENERATIVE_CANDIDATES,
  /** Models whose differences arrive as finished variants through the studio import route. */
  isImportable: (modelId: string): boolean => modelId === FLUX_3_IMAGE,
  /** A mask-free remover edits by name, so the region must say what is being removed. */
  requiresObjectName: (modelId: string): boolean => REQUIRES_OBJECT_NAME.includes(modelId),
  /** Jobs one generate of a shape queues: seeded candidates for the generative remover, else one. */
  candidatesFor: (modelId: string): number =>
    modelId === FLUX_2_KLEIN ? GENERATIVE_CANDIDATES : 1,
  /**
   * The default remover for a shape (FTD decision D4): the generative remover once the shape
   * names its object, LaMa otherwise or when the generative remover is not among `available`.
   */
  defaultFor: (objectName: string, available?: ReadonlyArray<string>): string =>
    objectName.trim() !== '' && (!available || available.includes(FLUX_2_KLEIN))
      ? FLUX_2_KLEIN
      : LAMA,
} as const
