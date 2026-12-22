import { useHost } from "@daive/sdk/web"
import { useMemo } from "react"
import type { RunHeads } from "../data/runs.ts"

/**
 * What the run and its children ask of me, as the core's cards (`Host.RunWaits`): the run's own
 * (the budget, a paused child, a write that may have left), and each working child's, a
 * sub-workflow's questions included, read on the child.
 */
export const RunAsks = ({
  run,
  heads,
}: {
  readonly run: string
  readonly heads: RunHeads | null
}) => {
  const host = useHost()
  const live = [
    ...new Set(
      [...(heads?.values() ?? [])].flatMap((head) =>
        head.run !== null &&
        (head.state === "working" || head.state === "needsMe" || head.state === "waiting")
          ? [head.run]
          : [],
      ),
    ),
  ].join(" ")
  const children = useMemo(() => (live === "" ? [] : live.split(" ")), [live])
  return (
    <div className="flex flex-col gap-2 empty:hidden">
      <host.RunWaits run={run} />
      {children.map((child) => (
        <host.RunWaits key={child} run={child} compact />
      ))}
    </div>
  )
}
