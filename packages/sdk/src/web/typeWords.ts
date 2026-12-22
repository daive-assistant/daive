import { useAtomValue } from "@effect/atom-react"
import { copiedFrom, type FieldType, isListType } from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import { namedSchemasAtom } from "./catalog.ts"
import { SdkWebMessages } from "./messages.ts"
import { typeKeyOf } from "./specs.ts"

/** How a type reads, whatever its depth: "Number", "List: object", "Target (gitlab.merge_request)",
 * a copy of a named schema by its label. */
export const useTypeWords = (): ((type: FieldType) => string) => {
  const t = useT(SdkWebMessages)
  const show = useText()
  const schemas = useAtomValue(namedSchemasAtom)
  const wordsOf = (type: FieldType): string => {
    const from = copiedFrom(type)
    if (from !== null) {
      const schema = schemas.find((one) => one.name === from)
      return schema === undefined ? from : show(schema.label)
    }
    if (isListType(type)) return t("type.listOf", { of: wordsOf(type.list) })
    if (typeof type === "object" && "target" in type) {
      return type.target === "*" ? t("type.target") : t("type.targetOf", { kind: type.target })
    }
    return t(`type.${typeKeyOf(type)}`)
  }
  return wordsOf
}
