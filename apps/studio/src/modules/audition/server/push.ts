// How a game's sheet comes in (docs/specs/010-audition/audition.md, The push): read, compared with the one before, and
// kept whole or not at all, with what was chosen following its moments in the same batch.
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import { type PushLook, pushed, type SheetFiles } from '../../../shared/audition/auditionApi'
import { ChangeWords } from '../../../shared/audition/changeWords'
import { CueSheet } from '../../../shared/audition/cueSheet'
import { CueSheetChange } from '../../../shared/audition/cueSheetChange'
import { telemetry } from '../../../shared/telemetry'
import { carry } from './carry'
import { Castings } from './castings/castings'
import { GameFiles } from './gameFiles'
import { type GameRow, Games } from './games'
import { auditionGame } from './schema'

/** A database row holds at most 2 MB; a sheet of two thousand moments takes less than half of it. */
const LARGEST_SHEET = 1_500_000

type Push = { readonly sheet: CueSheet; readonly files: SheetFiles }

/** The files the sheet names and the map leaves out; a file no sheet names is not kept. */
const mapped = (sheet: CueSheet, files: SheetFiles) => {
  const paths = CueSheet.files(sheet)
  return {
    files: Object.fromEntries(
      paths.flatMap((path) => (files[path] === undefined ? [] : [[path, files[path]]])),
    ),
    faults: paths.filter((path) => files[path] === undefined).map((path) => `files: no ${path}`),
  }
}

const readPush = async (request: Request, game: GameRow): Promise<Push> => {
  const text = await request.text()
  if (text.length > LARGEST_SHEET)
    return refuse(413, 'invalid_sheet', `A sheet holds at most ${LARGEST_SHEET} characters`)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return refuse(400, 'bad_request', 'A push is JSON')
  }
  const parsed = pushed.safeParse(body)
  if (!parsed.success) return refuse(400, 'bad_request', z.prettifyError(parsed.error))
  const reading = CueSheet.read(parsed.data.sheet)
  if (!reading.ok) return refuse(422, 'invalid_sheet', reading.faults.join('\n'))
  const { sheet } = reading
  if (game.sheetId !== null && game.sheetId !== sheet.id)
    return refuse(409, 'invalid_sheet', `This key is for ${game.sheetId}, not ${sheet.id}`)
  const { files, faults } = mapped(sheet, parsed.data.files)
  if (faults.length > 0) return refuse(422, 'invalid_sheet', faults.join('\n'))
  return { sheet, files }
}

const look = async (bucket: R2Bucket, game: GameRow, push: Push): Promise<PushLook> => {
  const before = Games.sheetOf(game)
  const there = await GameFiles.namesOf(bucket, game.id)
  return {
    says: ChangeWords.of(
      before === null ? null : { sheet: before, files: Games.filesOf(game) },
      push,
    ),
    missing: [...new Set(Object.values(push.files))].filter((name) => !there.has(name)),
  }
}

/** Keeps the sheet, all or nothing; refuses one whose files are not there yet. */
const keep = async (
  db: Database,
  bucket: R2Bucket,
  { game, push }: { readonly game: GameRow; readonly push: Push },
  now: Date,
): Promise<readonly string[]> => {
  const { says, missing } = await look(bucket, game, push)
  if (missing.length > 0)
    return refuse(409, 'files_missing', `Send these files first:\n${missing.join('\n')}`)
  const before = Games.sheetOf(game)
  const following =
    before === null
      ? []
      : await carry(db, game.id, CueSheetChange.between(before, push.sheet).moments, now)
  await db.batch([
    db
      .update(auditionGame)
      .set({
        name: push.sheet.name,
        sheetId: push.sheet.id,
        sheet: JSON.stringify(push.sheet),
        files: JSON.stringify(push.files),
        pushedAt: now,
      })
      .where(eq(auditionGame.id, game.id)),
    ...following,
  ])
  const having = (matter: 'sound' | 'music') =>
    new Set(push.sheet.moments.flatMap((one) => (one[matter] === undefined ? [] : [one.id])))
  await Castings.afterPush({ db, now }, game.id, {
    sound: having('sound'),
    music: having('music'),
  })
  telemetry.trace('audition', 'a sheet came in', {
    game: game.id,
    moments: push.sheet.moments.length,
    changes: says.length,
  })
  return says
}

export const Push = { read: readPush, look, keep } as const
