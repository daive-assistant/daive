import { ANY_KIND, type LabelledRef, WORKSPACE_KIND } from "@daive/sdk/contracts"
import type { ScriptFile } from "./script.ts"

/** The id and the label of a made-up target: what a script prints of it, what a function is asked. */
export const MADE_UP = "example"

/** The target of `kind` a test is given when I pick none: it exists nowhere. */
export const madeUpTarget = (kind: string): LabelledRef => ({
  kind: kind === ANY_KIND ? WORKSPACE_KIND : kind,
  id: MADE_UP,
  label: MADE_UP,
})

/**
 * The made-up target a script that is launched on targets is tested on; `null`: it is launched on a
 * workspace or on nothing, and needs none.
 */
export const exampleTargetOf = (file: Pick<ScriptFile, "bindings">): LabelledRef | null => {
  const binding = file.bindings.find((one) => one.kind !== WORKSPACE_KIND)
  return binding === undefined ? null : madeUpTarget(binding.kind)
}
