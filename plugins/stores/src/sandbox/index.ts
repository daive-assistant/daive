import { schemaFileText } from "@daive/sdk/contracts"
import { conversation, defineSandboxPlugin, type SeedContext, step } from "@daive/sdk/sandbox"
import { Clock, Effect, FileSystem, Path } from "effect"
import { ITEM_VERSION } from "../shared/items.ts"
import { StoresPlugin } from "../shared/plugin.ts"
import { storeText } from "../shared/store.ts"
import { itemsAt, SCHEMAS, STORES } from "./samples.ts"

export * from "./samples.ts"

/** Writes the three stores and their schemas as the project would hold them, and their items. */
const writeStores = (seed: SeedContext<typeof StoresPlugin>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const write = (file: string, content: string, mode = 0o644) =>
      fs
        .makeDirectory(path.dirname(file), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, content, { mode })))
    // First: they are read when their store is there.
    const items = itemsAt(yield* Clock.currentTimeMillis)
    for (const [store, all] of Object.entries(items)) {
      for (const item of all) {
        yield* write(
          path.join(seed.dataDirectory, "items", store, `${item.id}.json`),
          JSON.stringify({ version: ITEM_VERSION, item }),
          0o600,
        )
      }
    }
    // Schemas are the core's: their folder is beside this plugin's.
    const schemas = path.join(path.dirname(seed.authoredDirectory), "schemas")
    for (const schema of SCHEMAS) {
      yield* write(path.join(schemas, `${schema.name}.json`), schemaFileText(schema))
    }
    for (const [name, document] of Object.entries(STORES)) {
      yield* write(path.join(seed.authoredDirectory, `${name}.json`), storeText(document))
    }
  })

/** Claude looks for who waits for an answer, then asks me before it writes in a store. */
export const FOLLOW_UP = conversation("follow-up-contacts", {
  turns: [
    [
      step.say("I look for who is waiting for an answer."),
      step.callDaive(StoresPlugin.tools.find_items, {
        store: "contacts",
        where: { status: "waiting" },
      }),
      step.say("Chiara Lund answered this morning: I update her card."),
      step.callDaive(StoresPlugin.tools.update_item, {
        store: "contacts",
        id: "chiara",
        values: { status: "active" },
      }),
      step.say("Done. Elin Berg is still waiting."),
    ],
  ],
})

export default defineSandboxPlugin(StoresPlugin, {
  seed: (seed) => (seed.profile === "ready" ? writeStores(seed) : Effect.void),
  conversations: [FOLLOW_UP],
})
