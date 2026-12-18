import type { PermissionDecision, SessionOptions, Text } from "@daive/sdk/contracts"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { answerPermissionAtom, setSessionOptionsAtom } from "../../data/sessions.ts"
import { markAnswerSent } from "../../model/answerPace.ts"

/** How a session's requests are answered, wherever their card is drawn. */
export interface RequestAnswer {
  /** Answers the request `request`; gives back why it failed, if it did. */
  readonly answer: (request: string, decision: PermissionDecision) => Promise<Text | null>
  /** The plan was approved: the session goes on in the auto mode. */
  readonly planApproved: () => void
}

/**
 * Answers the requests of `session` as its page, its tile and the desk do: `AnswerPermission`,
 * then the auto mode once a plan is approved. Each answer sent holds the keys that answer back
 * for a moment (`answerPace.ts`). `onAnswered` hears each answer that went through, `onFailure`
 * why the change of mode after a plan failed (`null` once it did not).
 */
export const useRequestAnswer = (
  session: string,
  options: {
    readonly onAnswered?: ((request: string) => void) | undefined
    readonly onFailure?: ((failure: Text | null) => void) | undefined
  } = {},
): RequestAnswer => {
  const answer = useAtomSet(answerPermissionAtom, { mode: "promiseExit" })
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const setMode = async (next: SessionOptions) =>
    options.onFailure?.(
      failureTextOf(await setOptions({ payload: { id: session, options: next } })),
    )
  return {
    answer: async (requestId, decision) => {
      markAnswerSent()
      const failure = failureTextOf(await answer({ payload: { id: session, requestId, decision } }))
      if (failure === null) options.onAnswered?.(requestId)
      return failure
    },
    planApproved: () => void setMode({ permissionMode: "auto" }),
  }
}
