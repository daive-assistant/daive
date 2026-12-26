import {
  AUTO,
  askOrAuto,
  literal,
  namedSchemasOf,
  type PermissionHolder,
  Refused,
  variablesNamed,
} from "@daive/sdk/contracts"
import { Catalog, Permissions } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import { WorkflowsMessages } from "../../messages.ts"
import { followDocument } from "../../shared/document.ts"
import { WorkflowsPlugin } from "../../shared/plugin.ts"
import { variablesUsed } from "../../shared/refs.ts"
import { documentDigest, needsApproval, withWrite, writesOf } from "../../shared/writes.ts"
import { WorkflowFiles } from "./WorkflowFiles.ts"
import { WriteApprovals } from "./WriteApprovals.ts"

const t = WorkflowsMessages.text

/**
 * My workflows in Settings › Permissions: each write their function steps make, asking me or
 * leaving by itself. The truth stays `writes` of the document and my approval of it: a change here
 * writes the file and approves it as it then is, as a save of the editor does.
 */
export const WorkflowPermissions = Layer.effectDiscard(
  Effect.gen(function* () {
    const files = yield* WorkflowFiles
    const approvals = yield* WriteApprovals
    const catalog = yield* Catalog

    yield* (yield* Permissions).register({
      name: "workflows",
      label: t("permissions.label"),
      help: t("permissions.help"),
      holders: Stream.zipLatestAll(files.defs, approvals.changes, catalog.changes).pipe(
        Stream.map(([defs, approved, snapshot]) =>
          defs.flatMap(({ entry: { name, document } }): ReadonlyArray<PermissionHolder> => {
            if (document === null) return []
            const writes = writesOf(document, snapshot)
            const names = snapshot.variables.map((one) => one.name)
            const review =
              (document.writes ?? []).length === 0
                ? null
                : needsApproval(document, name, approved)
                  ? t("permissions.review")
                  : variablesNamed(snapshot.variables, variablesUsed(document, names)).some(
                        (one) => !one.approved,
                      )
                    ? t("permissions.variables")
                    : null
            return [
              {
                id: name,
                label: literal(document.label.trim() || name),
                route: `/p/${WorkflowsPlugin.id}/w/${encodeURIComponent(name)}`,
                ...(review === null ? {} : { review }),
                digest: documentDigest(document),
                permissions: writes.map((write) =>
                  askOrAuto({
                    id: write.id,
                    label: write.info?.label ?? literal(write.id),
                    detail: write.id,
                    auto: write.allowed,
                  }),
                ),
              },
            ]
          }),
        ),
      ),
      set: ({ holder, values }) =>
        Effect.gen(function* () {
          const document = (yield* files.get(holder.id))?.entry.document ?? null
          if (document === null || documentDigest(document) !== holder.digest) {
            return yield* new Refused({ message: t("refused.changed") })
          }
          const next = Object.entries(values).reduce(
            (now, [id, value]) => withWrite(now, id, value === AUTO),
            document,
          )
          yield* files.save(holder.id, next)
          if ((next.writes ?? []).length === 0) return
          // Approved as it is read from now on: with the schemas it refers to as they are.
          const snapshot = Option.getOrNull(yield* Stream.runHead(catalog.changes))
          yield* approvals.approve(
            holder.id,
            snapshot === null ? next : followDocument(next, namedSchemasOf(snapshot)),
          )
        }),
    })
  }),
)
