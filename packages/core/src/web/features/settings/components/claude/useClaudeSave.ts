import type { ClaudeSettingsChange, ClaudeSettingsDocument, Text } from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import type { InlineStatusState } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit, Redacted } from "effect"
import { createElement, useEffect, useState } from "react"
import { setClaudeSettingsAtom } from "../../data/claudeSettings.ts"

/** The file as the tab reads it: a missing file is an empty document, saved on no revision. */
export interface Saved {
  readonly document: ClaudeSettingsDocument
  readonly hidden: ReadonlyArray<string>
  readonly revision: string | null
}

/**
 * Sends a change made on `saved`, and says why it failed (`null` once saved); the secrets go as
 * `Redacted`, never kept in the page.
 */
export const useClaudeSave = (saved: Saved) => {
  const save = useAtomSet(setClaudeSettingsAtom, { mode: "promiseExit" })
  return async (
    change: ClaudeSettingsChange,
    secrets: Readonly<Record<string, string | null>> = {},
  ): Promise<Text | null> => {
    const exit = await save({
      payload: {
        revision: saved.revision,
        change,
        secrets: Object.fromEntries(
          Object.entries(secrets).map(([name, value]) => [
            name,
            value === null ? null : Redacted.make(value),
          ]),
        ),
      },
    })
    return Exit.isSuccess(exit) ? null : failureTextOf(exit)
  }
}

/** A patch sent at once, its row saying what became of it. */
export const useImmediatePatch = (saved: Saved) => {
  const save = useClaudeSave(saved)
  const [state, setState] = useState<InlineStatusState>("idle")
  const send = async (patch: ClaudeSettingsDocument): Promise<boolean> => {
    setState("saving")
    const failure = await save({ _tag: "Patch", patch })
    setState(failure === null ? "saved" : { error: createElement(TextView, { text: failure }) })
    return failure === null
  }
  return { state, send }
}

/**
 * A draft that follows what is saved while I have not changed it (another tab, Claude Code's own
 * `/model`, an editor), and stays mine once I have.
 */
export const useDraft = <A>(saved: A, same: (a: A, b: A) => boolean) => {
  const [draft, setDraft] = useState(saved)
  const [base, setBase] = useState(saved)
  useEffect(() => {
    if (same(saved, base)) return
    if (same(draft, base)) setDraft(saved)
    setBase(saved)
  }, [saved, base, draft, same])
  return [draft, setDraft] as const
}
