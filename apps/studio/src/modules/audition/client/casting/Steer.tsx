import type { RefObject } from 'react'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import type { Wish } from '../../../../shared/casting/steering'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import type { Asking } from './castingDesk'
import { type Scope, StandingWishes, WishForm } from './WishForm'

/** What was asked for, and the one place to ask (docs/specs/010-audition/audition.md, Saying what is wanted). */

/** What the face of a moment or a place tells of what is asked there. */
export type Steered = {
  readonly line: CastingLine | null
  readonly wishes: readonly Wish[]
  readonly isBehind: boolean
  readonly isRunning: boolean
  readonly hasJudge: boolean
  readonly mayChoose: boolean
  readonly asking: Asking | null
  /** The name of what is in hand, when new ones can begin from it. */
  readonly sourceName: string | null
  readonly field: RefObject<HTMLInputElement | null>
  readonly draft: string
  readonly setDraft: (text: string) => void
  /** What is open in the place of the notes: it stands where this does. */
  readonly opened: object | null
  readonly openPanel: { readonly game: (words: string) => void }
  readonly casting: { readonly takeBack: (wish: Wish) => Promise<void> }
  readonly cast: () => void
  readonly wish: (words: string, scope: Exclude<Scope, 'game'>) => Promise<boolean>
}

type Props = {
  readonly subject: JudgeSubject
  readonly face: Steered
}

export const Steer = ({ subject, face }: Props) => {
  if (!face.mayChoose || face.opened !== null) return null
  const { line, wishes, isBehind, casting, asking, isRunning, field, wish, openPanel, cast } = face
  const asked = new Set(wishes.map(({ words }) => words.toLowerCase()))
  return (
    <div className="cast-steer">
      <StandingWishes
        subject={subject}
        hasJudge={face.hasJudge}
        wishes={wishes}
        mayChoose={face.mayChoose}
        onTakeBack={(one) => void casting.takeBack(one)}
        onCast={isBehind && asking === null ? cast : null}
      />
      <WishForm
        subject={subject}
        field={field}
        text={face.draft}
        onText={face.setDraft}
        ready={(line?.suggests ?? []).filter((one) => !asked.has(one.toLowerCase())).slice(0, 3)}
        hand={face.sourceName}
        isRunning={isRunning}
        hasJudge={face.hasJudge}
        asking={asking}
        onWish={wish}
        onGame={openPanel.game}
      />
    </div>
  )
}
