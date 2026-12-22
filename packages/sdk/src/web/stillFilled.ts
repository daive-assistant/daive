import type { Binding } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { SdkWebMessages } from "./messages.ts"

/**
 * What fills an input from the targets of `bindings`, said before the input goes and takes it with
 * it (`SpecsEditor`'s `stillRead`): "gitlab.merge_request (source_branch)"; `null` when nothing does.
 */
export const useStillFilled = (
  bindings: ReadonlyArray<Binding> | undefined,
): ((name: string) => string | null) => {
  const t = useT(SdkWebMessages)
  return (name) => {
    const from = (bindings ?? []).flatMap(({ kind, inputs = {} }) => {
      const source = Object.hasOwn(inputs, name) ? inputs[name] : undefined
      if (source === undefined) return []
      const field = "field" in source && source.field !== undefined ? source.field : null
      return [field === null ? kind : `${kind} (${field})`]
    })
    return from.length === 0 ? null : t("specs.stillFilled", { from: from.join(", ") })
  }
}
