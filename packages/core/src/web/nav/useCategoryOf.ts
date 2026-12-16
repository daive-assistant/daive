import { FALLBACK_CATEGORY } from "@daive/sdk/contracts"
import { useSlots } from "@daive/sdk/web"
import { useCallback } from "react"
import type { CategoryOf } from "./sidebar.ts"

/** The category of each plugin that runs, from its manifest. */
export const useCategoryOf = (): CategoryOf => {
  const { plugins } = useSlots()
  return useCallback(
    (id: string) => plugins.find((one) => one.id === id)?.category ?? FALLBACK_CATEGORY,
    [plugins],
  )
}
