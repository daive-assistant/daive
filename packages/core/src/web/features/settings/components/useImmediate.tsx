import type { Preferences } from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import type { InlineStatusState } from "@daive/sdk/ui"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useState } from "react"
import { setPreferencesAtom } from "../data/preferences.ts"
import { SettingsWebMessages } from "../messages.ts"
import { sessionsPatch } from "../model/sessionDefaults.ts"

/** One default of a new session that applies at once, its row saying what became of it. */
export const useImmediate = <A,>(
  preferences: Preferences,
  patchOf: (value: A) => Parameters<typeof sessionsPatch>[1],
) => {
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const [state, setState] = useState<InlineStatusState>("idle")
  const [pending, setPending] = useState<A | null>(null)
  const change = async (next: A) => {
    setPending(next)
    setState("saving")
    const exit = await save({ payload: { patch: sessionsPatch(preferences, patchOf(next)) } })
    setPending(null)
    setState(
      Exit.isSuccess(exit)
        ? "saved"
        : { error: <TextView text={SettingsWebMessages.text("preferenceFailed")} /> },
    )
  }
  return { state, pending, change }
}
