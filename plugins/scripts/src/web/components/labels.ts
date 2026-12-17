import { type FieldType, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { type IconComponent, useTargetKindIcon } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useCallback } from "react"
import { ScriptMessages } from "../../messages.ts"
import { targetKindsAtom } from "../data/scripts.ts"
import { complexTypeOf, simpleTypeOf } from "../model/list.ts"

/**
 * A kind no active plugin describes, in words: its last segment, `_` as spaces, capital first
 * (`gitlab.merge_request` gives "Merge request"). Only shown until its plugin is listed.
 */
export const kindWords = (kind: string): string => {
  const words = (kind.split(".").at(-1) ?? kind).replaceAll("_", " ")
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** How a field type reads: "number", "target", "list". */
export const useTypeLabel = (): ((type: FieldType) => string) => {
  const t = useT(ScriptMessages)
  return useCallback(
    (type: FieldType) => {
      const simple = simpleTypeOf(type)
      return t(`type.${simple ?? complexTypeOf(type) ?? "string"}`)
    },
    [t],
  )
}

/**
 * How a kind of target reads: its label from the catalog, "Workspace" for a workspace, in words
 * while no plugin brings it.
 */
export const useKindLabel = (): ((kind: string) => string) => {
  const kinds = useAtomValue(targetKindsAtom)
  const text = useText()
  const t = useT(ScriptMessages)
  return useCallback(
    (kind: string) => {
      if (kind === WORKSPACE_KIND) return t("list.workspace")
      const found = AsyncResult.isSuccess(kinds)
        ? kinds.value.find((one) => one.kind === kind)
        : undefined
      return found === undefined ? kindWords(kind) : text(found.label)
    },
    [kinds, text, t],
  )
}

/** The icon of a kind of target: its plugin's look, a folder for a workspace. */
export const useKindIcon = (): ((kind: string) => IconComponent) => useTargetKindIcon()
