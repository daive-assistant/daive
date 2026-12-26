import type { Refused } from "@daive/sdk/contracts"
import { Catalog } from "@daive/sdk/server"
import { Effect } from "effect"
import { writesIssues } from "../../shared/issues.ts"
import type { ScriptInfo } from "../../shared/script.ts"
import { Approvals } from "./Approvals.ts"
import { functionsNow } from "./declaredWrites.ts"
import { Scripts } from "./Scripts.ts"

/**
 * A save is my gesture, in Daive's editor or on Settings › Permissions: the folder it leaves is
 * approved as saved, so that an automation may start the script alone, and the writes it declares
 * leave without asking. A folder that changed again before it was read is not what I saved, and one
 * Claude writes in now (a turn begun during the save) is not approved (`Approvals.approve` refuses):
 * either is left for the card to ask. Nor is one that declares a name no function writes by today:
 * the day a plugin offers it as a write, the script would make it alone, and I never saw it as one.
 * It does not start anyway, and its first start then asks, naming it. The save itself went through.
 */
export const makeApprovedSave = Effect.gen(function* () {
  const scripts = yield* Scripts
  const approvals = yield* Approvals
  const catalog = yield* Catalog
  return (save: Effect.Effect<ScriptInfo, Refused>) =>
    Effect.gen(function* () {
      const saved = yield* save
      const { script, fingerprints } = yield* scripts.reading(saved.name)
      const strays = writesIssues(script.file, yield* functionsNow(catalog))
      if (script.digest === saved.digest && strays.length === 0) {
        yield* approvals.approve(saved.name, fingerprints).pipe(Effect.ignore)
      }
      return saved
    })
})
