import { failureTextOf, navigate, useHost } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useState } from "react"
import { PagesMessages } from "../../messages.ts"
import { editPageAtom } from "../data/atoms.ts"
import { draftRoute } from "../routes.ts"

/** « Modify with Claude »: the working copy of a page of mine, Claude beside it. */
export const useEditWithClaude = (): {
  readonly edit: (name: string) => Promise<void>
  readonly pending: boolean
} => {
  const host = useHost()
  const open = useAtomSet(editPageAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  return {
    pending,
    edit: async (name) => {
      setPending(true)
      const exit = await open({ payload: { name } })
      setPending(false)
      if (Exit.isSuccess(exit)) {
        navigate(draftRoute(exit.value.id, true))
        return
      }
      const body = failureTextOf(exit)
      host.toast({
        tone: "danger",
        title: PagesMessages.text("edit.failed"),
        ...(body === null ? {} : { body }),
      })
    },
  }
}
