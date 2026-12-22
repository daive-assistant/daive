import { type FieldType, isListType } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { SdkWebMessages } from "./messages.ts"
import { typeKeyOf } from "./specs.ts"

/** How a type reads, whatever its depth: "Number", "List: object", "Target (gitlab.merge_request)". */
export const useTypeWords = (): ((type: FieldType) => string) => {
  const t = useT(SdkWebMessages)
  const wordsOf = (type: FieldType): string => {
    if (isListType(type)) return t("type.listOf", { of: wordsOf(type.list) })
    if (typeof type === "object" && "target" in type) {
      return type.target === "*" ? t("type.target") : t("type.targetOf", { kind: type.target })
    }
    return t(`type.${typeKeyOf(type)}`)
  }
  return wordsOf
}
