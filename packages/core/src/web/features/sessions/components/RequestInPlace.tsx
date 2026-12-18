import type { PermissionRequest } from "@daive/sdk/contracts"
import { useMemo } from "react"
import { ConversationSession } from "./conversation/folds.tsx"
import { RequestCard } from "./conversation/RequestCard.tsx"
import { SessionActionsContext, useStableActions } from "./conversation/SessionActions.tsx"
import { useRequestAnswer } from "./conversation/useRequestAnswer.ts"

/**
 * A request of `session` answered away from its conversation (the desk): its card as the page
 * draws it, "Run it myself" included, answered the same way (`useRequestAnswer`). `onAnswered`
 * hears an answer that went through.
 */
export const RequestInPlace = ({
  session,
  request,
  onAnswered,
}: {
  readonly session: string
  readonly request: PermissionRequest
  readonly onAnswered?: ((request: string) => void) | undefined
}) => {
  const answering = useRequestAnswer(session, { onAnswered })
  const actions = useStableActions({ ...answering, openTurn: () => undefined })
  const item = useMemo(() => ({ request, answer: null }), [request])
  return (
    <ConversationSession value={session}>
      <SessionActionsContext value={actions}>
        <RequestCard item={item} />
      </SessionActionsContext>
    </ConversationSession>
  )
}
