import {
  literal,
  type PermissionHolder,
  type PermissionOption,
  Refused,
} from "@daive/sdk/contracts"
import { Permissions } from "@daive/sdk/server"
import { Effect, Layer, Schema, Stream } from "effect"
import { AgentMessages } from "../../messages.ts"
import { Autonomy, DEFAULT_AUTONOMY } from "../../shared/document.ts"
import { agentRoute } from "../domain/agent.ts"
import { AgentStore } from "./AgentStore.ts"

const t = AgentMessages.text

const AUTONOMY = "autonomy"
const OPTIONS: ReadonlyArray<PermissionOption> = Autonomy.literals.map((value) => ({
  value,
  label: t(`autonomy.${value}`),
  alone: value === "auto",
}))

/** My agents in Settings › Permissions: the autonomy of each, saved as its editor does. */
export const AgentPermissions = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* AgentStore
    yield* (yield* Permissions).register({
      name: "agents",
      label: t("permissions.label"),
      help: t("permissions.help"),
      holders: store.entries.pipe(
        Stream.map((all) =>
          all.flatMap(
            ({ name, document, digest }): ReadonlyArray<PermissionHolder> =>
              document === null
                ? []
                : [
                    {
                      id: name,
                      label: literal(document.label.trim() || name),
                      route: agentRoute(name),
                      digest,
                      permissions: [
                        {
                          id: AUTONOMY,
                          label: t("permissions.item"),
                          value: document.autonomy ?? DEFAULT_AUTONOMY,
                          options: OPTIONS,
                        },
                      ],
                    },
                  ],
          ),
        ),
      ),
      set: ({ holder, values }) =>
        Effect.gen(function* () {
          const autonomy = values[AUTONOMY]
          if (!Schema.is(Autonomy)(autonomy)) return
          const document = (yield* store.get(holder.id))?.document ?? null
          if (document === null) {
            return yield* new Refused({ message: t("refused.unknown", { name: holder.id }) })
          }
          yield* store.save({ ...document, autonomy }, holder.id, holder.digest)
        }),
    })
  }),
)
