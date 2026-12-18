import { useT } from "@daive/sdk/i18n/react"
import { useSeenAtomValue } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import { memo, useContext } from "react"
import { writingAtom } from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { thinkingOpenIn } from "../../model/densityModel.ts"
import type { AnswerItem, Writing, WritingPlace } from "../../model/rowsModel.ts"
import { runBlockAction } from "./Commands.tsx"
import { ConversationSession, ShownHit, TurnDensity } from "./folds.tsx"
import { AssistantMessage, Thinking } from "./Messages.tsx"

/** Nothing written here: a block that only landed reads no draft. */
const NOT_WRITTEN = Atom.make((): Writing | null => null)

/**
 * A block of Claude's answer, written and landed on the same key (`answer-<turn>-<rank>`): the
 * same component, the same hooks, so that what it finished writing keeps its nodes once it lands.
 * The block being written is the only reader of the draft, and only while it is seen.
 */
export const AnswerBlock = memo(function AnswerBlock({
  turn,
  rank,
  landed,
  writing,
}: {
  readonly turn: string
  readonly rank: number
  readonly landed: AnswerItem | null
  readonly writing: WritingPlace | null
}) {
  const t = useT(SessionsWebMessages)
  const session = useContext(ConversationSession)
  const written = useSeenAtomValue(writing === null ? NOT_WRITTEN : writingAtom(session))
  const hit = useContext(ShownHit)
  const density = useContext(TurnDensity)
  const live =
    written !== null && writing !== null && written.turn === turn && written.rank === rank
      ? written
      : null
  const thinking = live === null ? landed?.kind === "thinking" : live.block === "thinking"
  const text = live?.text ?? landed?.text ?? ""
  const cut = live?.cut === true
  const seq = landed?.seq
  const marked = seq !== undefined && hit === seq
  return (
    <div
      data-seq={seq}
      // Ringed when its match is not painted (a folded part); painted, it is enough.
      className={
        marked
          ? "rounded-md ring-2 ring-focus/50 ring-offset-4 ring-offset-raised data-search-marked:ring-0 data-search-marked:ring-offset-0"
          : ""
      }
    >
      {thinking ? (
        <Thinking
          text={text}
          live={live !== null && !cut}
          foldKey={`thinking:${turn}-${rank}`}
          byDefault={thinkingOpenIn(density)}
        />
      ) : (
        <AssistantMessage
          text={text}
          codeAction={runBlockAction}
          streaming={live !== null}
          cut={cut}
        />
      )}
      {cut ? <p className="mt-1 text-small text-tertiary">{t("stoppedHere")}</p> : null}
    </div>
  )
})
