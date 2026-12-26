import { ASK, askOrAuto, literal, type PermissionHolder, Refused } from "@daive/sdk/contracts"
import { Permissions } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { ToolsMessages } from "../../messages.ts"
import { ToolsPlugin } from "../../shared/plugin.ts"
import type { ToolEntry } from "../../shared/rpcs.ts"
import { declaredOf } from "../../shared/tool.ts"
import { Tools } from "./Tools.ts"

const t = ToolsMessages.text

const CALL = "call"

/** Whether each call asks me whatever I choose: it acts outside, or its script writes alone. */
const actsOutside = ({ document, script }: ToolEntry): boolean =>
  document === null || declaredOf(document).writes || (script?.writes.length ?? 0) > 0

/** My MCP Tools in Settings › Permissions: whether each call asks me, saved as its page does. */
export const ToolPermissions = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools
    yield* (yield* Permissions).register({
      name: "tools",
      label: t("permissions.label"),
      help: t("permissions.help"),
      holders: tools.changes.pipe(
        Stream.map((state) =>
          state.tools.flatMap((tool): ReadonlyArray<PermissionHolder> => {
            const { name, document, digest, standing } = tool
            if (document === null) return []
            const outside = actsOutside(tool)
            return [
              {
                id: name,
                label: literal(document.label.trim() || name),
                route: `/p/${ToolsPlugin.id}/t/${encodeURIComponent(name)}`,
                ...(standing === "accepted" ? {} : { review: t("permissions.review") }),
                digest,
                permissions: [
                  askOrAuto({
                    id: CALL,
                    label: t("permissions.call"),
                    auto: !outside && !declaredOf(document).confirm,
                    ...(outside ? { locked: t("permissions.outside") } : {}),
                  }),
                ],
              },
            ]
          }),
        ),
      ),
      set: ({ holder, values }) =>
        Effect.gen(function* () {
          const found = (yield* tools.now).tools.find((one) => one.name === holder.id)
          if (found?.document == null) {
            return yield* new Refused({ message: t("refused.unknown", { name: holder.id }) })
          }
          const { confirm: _, ...rest } = found.document
          yield* tools.save({
            previous: holder.id,
            name: holder.id,
            document: values[CALL] === ASK ? { ...rest, confirm: true } : rest,
            base: holder.digest,
          })
        }),
    })
  }),
)
