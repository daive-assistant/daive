import type { CatalogSnapshot, MenuContext, TargetLookup, TargetRef } from "@daive/sdk/contracts"
import { catalogAtom, workspacesAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { useMemo } from "react"
import { menuContextOf } from "../model/launchModel.ts"
import { refsKey, targetsAtom, watchedTargetsAtom } from "./catalog.ts"

/** The catalog and the workspaces, as the menus plan with; `null` until the catalog is read. */
export const useMenuContext = (): {
  readonly catalog: CatalogSnapshot
  readonly context: MenuContext
} | null => {
  const catalog = useAtomValue(catalogAtom)
  const workspaces = useAtomValue(workspacesAtom)
  return useMemo(() => {
    if (!AsyncResult.isSuccess(catalog)) return null
    const known = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
    return { catalog: catalog.value, context: menuContextOf(catalog.value, known) }
  }, [catalog, workspaces])
}

type Lookups = AsyncResult.AsyncResult<ReadonlyArray<TargetLookup>, unknown>

const idle: Atom.Atom<Lookups> = Atom.make(AsyncResult.initial())

/** The snapshots of these targets, read again when `active`. */
export const useTargets = (refs: ReadonlyArray<TargetRef>, active = true): Lookups =>
  useAtomValue(active && refs.length > 0 ? targetsAtom(refsKey(refs)) : idle)

/**
 * What `useWatchedTargets` reads, for an atom that follows targets of its own: one atom per list
 * of refs, which starts empty when the list changes.
 */
export const watchedTargetsOf = (refs: ReadonlyArray<TargetRef>): Atom.Atom<Lookups> =>
  watchedTargetsAtom(refsKey(refs))

/**
 * The snapshots of these targets, kept up to date while `active`: the actions menu and the next
 * step follow a target that changes under my eyes (a pipeline fails).
 */
export const useWatchedTargets = (refs: ReadonlyArray<TargetRef>, active = true): Lookups =>
  useAtomValue(active && refs.length > 0 ? watchedTargetsAtom(refsKey(refs)) : idle)
