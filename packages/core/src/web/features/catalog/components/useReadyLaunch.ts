import {
  adoptedPlaceOf,
  adoptedRunOf,
  type Launchable,
  LaunchRefused,
  launchableIn,
  plan as planLaunch,
  type RunSummary,
  type TargetSnapshot,
  type Text,
} from "@daive/sdk/contracts"
import { failureTextOf, type LaunchInput } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useMemo, useState } from "react"
import { holderRunAtom, launchAtom } from "../data/catalog.ts"
import { useMenuContext, useTargets } from "../data/useCatalog.ts"
import { CatalogWebMessages } from "../messages.ts"
import { choicesOf, startOfLaunch } from "../model/launchModel.ts"
import { snapshotsOf } from "../model/menuModel.ts"
import { type Reads, useLaunchReads } from "./LaunchForm.tsx"

/** The refusal of `Launch`, said in its words. */
const refusalTextOf = (exit: Exit.Exit<unknown, unknown>): Text => {
  if (Exit.isFailure(exit)) {
    const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
    if (error instanceof LaunchRefused) return error.message
  }
  return failureTextOf(exit) ?? CatalogWebMessages.text("refused")
}

/** A launch planned without its dialog (`useReadyLaunch`). */
export interface ReadyLaunch {
  readonly catalog: ReturnType<typeof useMenuContext>
  readonly launchable: Launchable | null
  /** Its targets as read; `null` until then, or when one is gone. */
  readonly snapshots: ReadonlyArray<TargetSnapshot> | null
  /** Everything it depends on is read: `ready` will not change by itself. */
  readonly settled: boolean
  /** The plan needs nothing of me. */
  readonly ready: boolean
  /** Launches it as planned; only once `ready`. */
  readonly start: () => Promise<
    | { readonly _tag: "Launched"; readonly run: RunSummary }
    | { readonly _tag: "Refused"; readonly message: Text }
  >
}

/**
 * The launch of `input` planned as the dialog plans it (the same plan, the same reads), for what
 * launches without opening it when nothing is missing: the launch button, and `Host.launchNow`.
 */
export const useReadyLaunch = (input: LaunchInput): ReadyLaunch => {
  const catalog = useMenuContext()
  const lookups = useTargets(input.targets)
  const reuse = input.reuse ?? null
  const adoptedRead = useAtomValue(holderRunAtom(adoptedRunOf(reuse)))
  const adoptedPlacement = AsyncResult.isSuccess(adoptedRead) ? adoptedRead.value.placement : null
  const adopted = useMemo(
    () =>
      adoptedPlacement === null || adoptedPlacement.workspace === null
        ? undefined
        : adoptedPlaceOf(adoptedPlacement),
    [adoptedPlacement],
  )
  const [reads, setReads] = useState<Reads>({})
  const launch = useAtomSet(launchAtom, { mode: "promiseExit" })

  const launchable =
    catalog === null || input.subject === undefined
      ? null
      : launchableIn(catalog.catalog, input.subject)
  // The same array while the read does not change: the plan below is made again only then.
  const empty = input.targets.length === 0
  const snapshots = useMemo<ReadonlyArray<TargetSnapshot> | null>(
    () => (empty ? [] : AsyncResult.isSuccess(lookups) ? snapshotsOf(lookups.value) : null),
    [empty, lookups],
  )
  const prefill = input.prefill
  const planned = useMemo(
    () =>
      catalog === null || launchable === null || snapshots === null || input.batch === true
        ? null
        : planLaunch({
            launchable,
            targets: snapshots,
            kinds: catalog.context.kinds,
            workspaces: catalog.context.workspaces,
            reads,
            choices: choicesOf(prefill),
            ...(adopted === undefined ? {} : { adopted }),
          }),
    [catalog, launchable, snapshots, reads, prefill, adopted, input.batch],
  )
  const plans = useMemo(() => (planned === null ? [] : [planned]), [planned])
  useLaunchReads(plans, reads, setReads)
  const request = planned?.request ?? null

  return {
    catalog,
    launchable,
    snapshots,
    settled:
      catalog !== null &&
      (empty || !AsyncResult.isInitial(lookups)) &&
      (planned === null || planned.needs.every((need) => need._tag !== "Reading")),
    ready: request !== null,
    start: async () => {
      if (request === null) {
        return { _tag: "Refused", message: CatalogWebMessages.text("refused") }
      }
      const leaving = startOfLaunch(undefined, prefill?.start)
      const exit = await launch({
        payload: {
          request: reuse === null ? request : { ...request, reuse },
          ...(leaving === undefined ? {} : { start: leaving }),
        },
      })
      return Exit.isFailure(exit)
        ? { _tag: "Refused", message: refusalTextOf(exit) }
        : { _tag: "Launched", run: exit.value.run }
    },
  }
}
