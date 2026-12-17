import type { Firing } from "@daive/sdk/contracts"
import { AsyncResult } from "effect/reactivity"
import { useRef } from "react"
import { useTargets } from "../../catalog/index.ts"
import { firingTargetsOf, targetLabelsOf } from "../model/rules.ts"

/**
 * The labels of the targets of these firings (`team/api!42`), by `targetKey`, read through the
 * catalog. What was read stays while the list changes (a new firing), so that a row does not go
 * back to its kind and id while the new list is read.
 */
export const useTargetLabels = (firings: ReadonlyArray<Firing>): ReadonlyMap<string, string> => {
  const lookups = useTargets(firingTargetsOf(firings))
  const kept = useRef<ReadonlyMap<string, string>>(new Map())
  if (AsyncResult.isSuccess(lookups)) {
    kept.current = new Map([...kept.current, ...targetLabelsOf(lookups.value)])
  }
  return kept.current
}
