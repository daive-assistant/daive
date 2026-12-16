import { useText } from "@daive/sdk/i18n/react"
import { useCallback, useMemo } from "react"
import type { SettingSpec } from "../../model/claudeCatalog.ts"
import { type ClaudeMessageKey, ClaudeWebMessages } from "./messages.ts"

const MESSAGES: Readonly<Record<string, unknown>> = ClaudeWebMessages.messages.en

/** Whether the catalog has a message without parameters under `key`. */
export const hasMessage = (key: string): key is ClaudeMessageKey =>
  typeof MESSAGES[key] === "string"

/**
 * The texts the catalog keys by name (`s_<key>`, `o_<key>_<option>`, `e_<event>`): a setting's
 * title and help, an option's label (the option itself when the catalog has none).
 */
export const useClaudeLabels = () => {
  const text = useText()
  const message = useCallback(
    (key: string, fallback: string) =>
      hasMessage(key) ? text(ClaudeWebMessages.text(key as "tri_on")) : fallback,
    [text],
  )
  return useMemo(
    () => ({
      /** A `Text` the server sent, in the reader's language. */
      text,
      message,
      title: (setting: SettingSpec) => message(`s_${setting.id}`, setting.id),
      help: (setting: SettingSpec) => message(`s_${setting.id}Help`, ""),
      option: (id: string, value: string) => message(`o_${id}_${value}`, value),
      event: (event: string) => message(`e_${event}`, ""),
    }),
    [message, text],
  )
}
