import type { Text } from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import type { InlineStatusState } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import type { Exit } from "effect"
import { useState } from "react"

const stateOf = (failure: Text | null): InlineStatusState =>
  failure === null ? "saved" : { error: <TextView text={failure} /> }

/**
 * A change saved as soon as I make it: the value shown meanwhile, then what became of it beside the
 * control. What the server follows is shown again once it answered, so a refusal puts the old value
 * back.
 */
export const useChange = <A,>(send: (value: A) => Promise<Exit.Exit<unknown, unknown>>) => {
  const [state, setState] = useState<InlineStatusState>("idle")
  const [pending, setPending] = useState<A | null>(null)
  const change = async (value: A) => {
    setPending(value)
    setState("saving")
    const exit = await send(value)
    setPending(null)
    setState(stateOf(failureTextOf(exit)))
  }
  return { state, pending, change }
}
