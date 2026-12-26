import {
  AUTO,
  askOrAuto,
  type OperationInfo,
  type Permission,
  secretWriteOf,
} from "@daive/sdk/contracts"
import { ScriptMessages } from "../../messages.ts"
import { declaredWritesOf, functionNameOf } from "../../shared/rpcs.ts"
import { type ScriptFile, type ScriptInfo, withWrite, writesOf } from "../../shared/script.ts"

type Functions = ReadonlyArray<Pick<OperationInfo, "id" | "label" | "plugin" | "effect">>

/**
 * The writes of `script`, for Settings › Permissions: those its code imports, in the order of the
 * catalog, then those it declares besides. One it declares leaves without asking me once I approved
 * its folder. A request with a secret is the vault's to approve. Pure.
 */
export const permissionsOfScript = (
  script: Pick<ScriptInfo, "file" | "uses">,
  functions: Functions,
): ReadonlyArray<Permission> => {
  const uses = new Set(script.uses ?? [])
  const declared = new Set(writesOf(script.file))
  const imported = functions.filter(
    (one) =>
      one.effect === "write" &&
      !declared.has(one.id) &&
      uses.has(`${one.plugin}.${functionNameOf(one.id)}`),
  )
  return [
    ...declaredWritesOf(script.file, functions).map((one) =>
      askOrAuto({
        id: one.function,
        label: one.label,
        detail: one.function,
        auto: true,
        ...(secretWriteOf(one.function) === null
          ? {}
          : { locked: ScriptMessages.text("permissions.vault") }),
      }),
    ),
    ...imported.map((one) =>
      askOrAuto({ id: one.id, label: one.label, detail: one.id, auto: false }),
    ),
  ].toSorted((a, b) => a.id.localeCompare(b.id))
}

/** `file` with each write of `values` declared, or asking again. */
export const withPermissions = (
  file: ScriptFile,
  values: Readonly<Record<string, string>>,
): ScriptFile =>
  Object.entries(values).reduce((now, [id, value]) => withWrite(now, id, value === AUTO), file)
