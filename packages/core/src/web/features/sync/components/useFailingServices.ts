import { useSlots } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { useMemo } from "react"
import { failingSourcesAtom } from "../data/sources.ts"
import { failingOwners } from "../model/syncMark.ts"

/**
 * The names of the plugins whose data sources fail now, once each: what they give the palette may
 * be missing or old, and its foot says so.
 */
export const useFailingServices = (): ReadonlyArray<string> => {
  const failing = useAtomValue(failingSourcesAtom)
  const { plugins } = useSlots()
  return useMemo(
    () =>
      failingOwners(failing).map(
        (owner) => plugins.find((plugin) => plugin.id === owner)?.name ?? owner,
      ),
    [failing, plugins],
  )
}
