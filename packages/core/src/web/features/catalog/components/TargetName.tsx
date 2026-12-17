import type { TargetRef } from "@daive/sdk/contracts"
import { AsyncResult } from "effect/reactivity"
import { useWatchedTargets } from "../data/useCatalog.ts"

/**
 * A target named as its plugin publishes it: its reference, then its title (`team/api!42 · Fix
 * login redirect`); its id while it is read, or once it is gone.
 */
export const TargetName = ({ target }: { readonly target: TargetRef }) => {
  const lookups = useWatchedTargets([target])
  const [found] = AsyncResult.isSuccess(lookups) ? lookups.value : []
  if (found?._tag !== "Found") return <>{target.id}</>
  const { label, title } = found.snapshot
  return (
    <>
      {label}
      {title === "" || title === label ? null : (
        <span className="font-normal text-secondary"> · {title}</span>
      )}
    </>
  )
}
