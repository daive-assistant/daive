import type { Subject } from "@daive/sdk/contracts"
import { useText } from "@daive/sdk/i18n/react"
import { catalogValueAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { useCallback } from "react"
import { kindLabelOf } from "../../catalog/index.ts"

/** The word of a run's kind of action ("Agent", "Session"), as the catalog says it. */
export const useKindWord = (): ((subject: Subject) => string) => {
  const show = useText()
  const catalog = useAtomValue(catalogValueAtom)
  return useCallback((subject: Subject) => show(kindLabelOf(catalog, subject)), [show, catalog])
}
