/**
 * `yarn studio brainstorm gallery` (docs/specs/015-studio/brainstorming.md, Gallery view): fill a
 * query's Gallery with `Gallery.run`, the page's own loop, and with `--wait` read its takes' states
 * until they land, printing seconds to the first take and to all.
 */

import { Gallery } from '../../src/shared/brainstorm/gallery'
import { galleryAngleCountOf, TAKES_PER_ANGLE } from '../../src/shared/brainstorm/limits'
import { messageOf, sleep } from '../../src/shared/kernel'
import { BrainstormAnswer, type BrainstormPicture } from '../../src/shared/types/brainstorm'
import { operand, textFlag, usage, type Command } from '../registry'
import {
  API,
  encoded,
  inFlight,
  PICTURE_READ_MS,
  secondsText,
  since,
  WAIT_DEFAULT_SECONDS,
  waitSecondsOf,
} from './brainstormShared'

/** A query's Gallery angles, one line each: its number, name and how many takes landed. */
const angleLines = (takes: ReadonlyArray<BrainstormPicture>): string[] => {
  const names = Map.groupBy(takes, (take) => Math.floor(take.position / TAKES_PER_ANGLE))
  return [...names.entries()].map(
    ([angle, pair]) =>
      `angle ${String(angle + 1).padEnd(3)} ${pair[0]?.direction ?? ''}  ${pair.filter((take) => take.state === 'done').length} done`,
  )
}

export const galleryCommand: Command = {
  path: ['brainstorm', 'gallery'],
  usage: '<queryId> [--angles n] [--wait [s]]',
  summary: 'fill a query’s Gallery: two pictures for each of 16, 24 or 32 angles',
  flags: {
    angles: 'how many angles (16, 24 or 32; the brainstorm’s own count by default)',
    wait: `wait for the takes, at most s seconds (${WAIT_DEFAULT_SECONDS} by default)`,
  },
  run: async (context) => {
    const queryId = operand(context, galleryCommand, 0, 'query id')
    const fix = `yarn studio brainstorm gallery ${queryId} --angles 16 --wait`
    const asked = textFlag(context, 'angles')
    const chosen = asked === null ? null : galleryAngleCountOf(Number(asked))
    if (asked !== null && chosen === null) throw usage('the angles are 16, 24 or 32', fix)
    const waitSeconds = waitSecondsOf(context, fix)
    const client = context.client()
    const { view } = await client.getJson(
      `${API}/queries/${encoded(queryId)}`,
      BrainstormAnswer.view,
    )
    const { brainstormId } = view.query
    const angles =
      chosen ??
      (
        await client.getJson(
          `${API}/brainstorms/${encoded(brainstormId)}`,
          BrainstormAnswer.brainstorm,
        )
      ).brainstorm.galleryAngles
    // As the page does on arrival: the queued pictures of other queries are set aside.
    await client.postJson(
      `${API}/brainstorms/${encoded(brainstormId)}/focus`,
      { queryId },
      BrainstormAnswer.focus,
    )
    const started = Date.now()
    const timings: { firstTake: number | null; allTakes: number | null } = {
      firstTake: null,
      allTakes: null,
    }
    let takes: ReadonlyArray<BrainstormPicture> = view.gallery
    const note = (next: ReadonlyArray<BrainstormPicture>) => {
      takes = next
      if (timings.firstTake === null && takes.some((take) => take.state === 'done'))
        timings.firstTake = since(started, Date.now())
    }
    const refusals: string[] = []
    // Read inside the polling loop and cleared when the gallery is filled.
    const progress = { filling: true }
    const filled = Gallery.run(
      {
        writeAngles: (id, count) =>
          client.postJson(
            `${API}/queries/${encoded(id)}/angles`,
            { angles: count },
            BrainstormAnswer.angles,
          ),
      },
      { queryId, angles },
      {
        onTakes: (next) => {
          context.say(`  ${next.length} takes written`)
          note(next)
        },
        onRefusal: (_key, error) => {
          const message = messageOf(error)
          refusals.push(message)
          context.say(`  refused: ${message}`)
        },
      },
    ).finally(() => {
      progress.filling = false
    })
    const readTakes = async (until: number) => {
      while (Date.now() < until && (progress.filling || takes.some(inFlight))) {
        await sleep(PICTURE_READ_MS)
        if (!takes.some(inFlight)) continue
        try {
          const { pictures } = await client.getJson(
            `${API}/queries/${encoded(queryId)}/pictures`,
            BrainstormAnswer.pictureStatuses,
          )
          const byId = new Map(pictures.map((status) => [status.id, status]))
          note(takes.map((take) => ({ ...take, ...byId.get(take.id) })))
        } catch (error) {
          context.say(`  the studio could not be read (${messageOf(error)}); reading again`)
        }
      }
    }
    await Promise.all([
      filled,
      waitSeconds === null ? undefined : readTakes(started + waitSeconds * 1000),
    ])
    if (waitSeconds !== null && takes.length > 0 && !takes.some(inFlight))
      timings.allTakes = since(started, Date.now())
    return {
      lines: [
        ...angleLines(takes),
        ...refusals.map((refusal) => `refused   ${refusal}`),
        `timing    first take ${secondsText(timings.firstTake)}, all takes ${secondsText(timings.allTakes)}`,
      ],
      json: { angles, takes, refusals, timings },
    }
  },
}
