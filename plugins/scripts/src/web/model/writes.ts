import { importedNames } from "@daive/sdk/ui"
import type { SaveApproval, ScriptFunction, ScriptModule } from "../../shared/rpcs.ts"
import { SCRIPT_FILE, type ScriptFile, writesOf } from "../../shared/script.ts"

/**
 * The writes a script declares (`writes` of `script.json`), as its editor chooses them and says
 * what a save approves of them. Pure.
 */

/** The functions that write a plugin offers scripts, under its module. */
export interface WriteGroup {
  readonly module: ScriptModule
  readonly writes: ReadonlyArray<ScriptFunction>
}

/** The modules that offer a function that writes, each with those functions, in their order. */
export const writeGroupsOf = (modules: ReadonlyArray<ScriptModule>): ReadonlyArray<WriteGroup> =>
  modules
    .map((module) => ({ module, writes: module.functions.filter((one) => one.writes) }))
    .filter((group) => group.writes.length > 0)

/**
 * `file` declaring the write `id` (`on`), after those it declares already, or no longer: the key
 * goes once it declares none, as a new script's file has none.
 */
export const withWrite = (file: ScriptFile, id: string, on: boolean): ScriptFile => {
  const current = writesOf(file)
  const next = on
    ? current.includes(id)
      ? current
      : [...current, id]
    : current.filter((one) => one !== id)
  const { writes: _, ...rest } = file
  return next.length === 0 ? rest : { ...rest, writes: next }
}

/**
 * The functions that write that `code` imports from their module without `file` declaring them:
 * each of their calls will ask me. An import read from the text, a namespace's included.
 */
export const undeclaredWritesOf = (
  code: string,
  file: Pick<ScriptFile, "writes">,
  modules: ReadonlyArray<ScriptModule>,
): ReadonlyArray<ScriptFunction> => {
  const declared = new Set(writesOf(file))
  return modules.flatMap((module) => {
    const imported = new Set(importedNames(code, module.specifier))
    return module.functions.filter(
      (one) => one.writes && imported.has(one.name) && !declared.has(one.function),
    )
  })
}

/**
 * The writes of `declared` that the folder as I last approved it did not declare: those a save
 * approves anew. All of them when I never approved the folder, or when its `script.json` changed
 * on disk since; otherwise those its `script.json` on disk does not name.
 */
export const newWritesOf = (
  declared: ReadonlyArray<string>,
  approval: Pick<SaveApproval, "unseen" | "shownChanged" | "writes">,
): ReadonlySet<string> => {
  if (approval.unseen || approval.shownChanged.includes(SCRIPT_FILE)) return new Set(declared)
  const approved = new Set(approval.writes.map((one) => one.function))
  return new Set(declared.filter((one) => !approved.has(one)))
}
