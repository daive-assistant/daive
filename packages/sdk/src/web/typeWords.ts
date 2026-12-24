import { useAtomValue } from "@effect/atom-react"
import { ANY_KIND, type FieldType, isListType, schemaOf } from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import { namedSchemasAtom } from "./catalog.ts"
import { SdkWebMessages } from "./messages.ts"
import { typeKeyOf } from "./specs.ts"

/**
 * How a type reads, whatever its depth: "Number", "List: object", "Relation to Contact", a copy of a
 * named schema by its label.
 */
export const useTypeWords = (): ((type: FieldType) => string) => {
  const t = useT(SdkWebMessages)
  const show = useText()
  const schemas = useAtomValue(namedSchemasAtom)
  const wordsOf = (type: FieldType): string => {
    const from = schemaOf(type)
    if (from !== null) {
      const schema = schemas.find((one) => one.name === from)
      return schema === undefined ? from : show(schema.label)
    }
    if (isListType(type)) return t("type.listOf", { of: wordsOf(type.list) })
    if (typeof type === "object" && "target" in type) {
      const to = schemas.find((one) => one.name === type.target)
      return type.target === ANY_KIND
        ? t("type.target")
        : t("type.targetOf", { to: to === undefined ? type.target : show(to.label) })
    }
    return t(`type.${typeKeyOf(type)}`)
  }
  return wordsOf
}
