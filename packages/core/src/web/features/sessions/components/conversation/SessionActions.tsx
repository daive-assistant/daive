import type { PermissionDecision, Text } from "@daive/sdk/contracts"
import type { SessionFacts } from "@daive/sdk/web"
import { createContext, useContext, useMemo, useRef } from "react"

/**
 * What the rows of a conversation do to their session: one object for the page's life, whose
 * functions read the latest state, so that no row is drawn again because its page was.
 */
export interface SessionActions {
  /** Answers the request `request`; gives back why it failed, if it did. */
  readonly answer: (request: string, decision: PermissionDecision) => Promise<Text | null>
  /** The plan was approved: the session goes on in the auto mode. */
  readonly planApproved: () => void
  /** Opens the old turn `key` and brings it into view. */
  readonly openTurn: (key: string) => void
}

const NO_ACTIONS: SessionActions = {
  answer: async () => null,
  planApproved: () => undefined,
  openTurn: () => undefined,
}

export const SessionActionsContext = createContext<SessionActions>(NO_ACTIONS)

/** What the rows of the conversation drawn do to its session. */
export const useSessionActions = (): SessionActions => useContext(SessionActionsContext)

/** `actions` as one object for the component's life, its functions calling the latest ones. */
export const useStableActions = (actions: SessionActions): SessionActions => {
  const latest = useRef(actions)
  latest.current = actions
  return useMemo(
    () => ({
      answer: (request, decision) => latest.current.answer(request, decision),
      planApproved: () => latest.current.planApproved(),
      openTurn: (key) => latest.current.openTurn(key),
    }),
    [],
  )
}

/**
 * Opens a task of the session beside its conversation (its end line's « Open »); `null` where
 * nothing opens beside (a tile, a panel): the line offers none.
 */
export const OpenTaskContext = createContext<((task: string) => void) | null>(null)

const NO_FACTS: SessionFacts = { id: "", cwd: "", run: null, outputForm: null }

/** What the rows of a conversation need of its session (`sessionFactsAtom`). */
export const SessionFactsContext = createContext<SessionFacts>(NO_FACTS)

/** What the conversation drawn needs of its session. */
export const useSessionFacts = (): SessionFacts => useContext(SessionFactsContext)
