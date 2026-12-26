import type { PermissionHolder } from "@daive/sdk/contracts"
import { Catalog, Permissions } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { actionDefOfScript, type ScriptInfo } from "../../shared/script.ts"
import { permissionsOfScript, withPermissions } from "../domain/permissions.ts"
import { scriptEditorRoute } from "../domain/routes.ts"
import { Approvals } from "./Approvals.ts"
import { makeScriptAuthors } from "./Author.ts"
import { makeApprovedSave } from "./approvedSave.ts"
import { checkedScripts, functionsNow } from "./declaredWrites.ts"
import { Scripts } from "./Scripts.ts"
import { isScriptApproved } from "./variables.ts"

const t = ScriptMessages.text

/**
 * My scripts in Settings › Permissions: each write one makes, asking me or leaving by itself. The
 * truth stays `writes` of its `script.json` and my approval of its folder: a change here is a save
 * of the editor, on a folder I already approved as it is (the core refuses one that waits for my
 * review).
 */
export const ScriptPermissions = Layer.effectDiscard(
  Effect.gen(function* () {
    const scripts = yield* Scripts
    const approvals = yield* Approvals
    const catalog = yield* Catalog
    const authors = yield* makeScriptAuthors
    const approved = yield* makeApprovedSave

    const holderOf = (script: ScriptInfo) =>
      Effect.gen(function* () {
        const permissions = permissionsOfScript(script, yield* functionsNow(catalog))
        const review = !(yield* approvals.isApprovedAs(script.name, script.digest))
          ? t("permissions.review")
          : !(yield* isScriptApproved(approvals, catalog, script))
            ? t("permissions.variables")
            : null
        return {
          id: script.name,
          label: actionDefOfScript(script).label,
          route: scriptEditorRoute(script.name),
          ...(review === null ? {} : { review }),
          digest: script.digest,
          permissions,
        } satisfies PermissionHolder
      })

    yield* (yield* Permissions).register({
      name: "scripts",
      label: t("permissions.label"),
      help: t("permissions.help"),
      holders: checkedScripts(scripts, catalog, approvals.changes).pipe(
        Stream.mapEffect((all) => Effect.forEach(all, holderOf)),
      ),
      set: ({ holder, values }) =>
        Effect.gen(function* () {
          const { file, code } = yield* scripts.source(holder.id)
          const next = withPermissions(file, values)
          yield* approved(
            authors.save(
              holder.id,
              holder.id,
              next,
              scripts.save({
                previous: holder.id,
                name: holder.id,
                file: next,
                code,
                base: holder.digest,
                force: false,
              }),
            ),
          )
        }),
    })
  }),
)
