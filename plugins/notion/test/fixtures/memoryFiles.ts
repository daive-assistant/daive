import { type FileSpec, type JsonFile, PluginFiles } from "@daive/sdk/server"
import { Effect, Schema } from "effect"

/** The plugin's files in memory, as JSON: what a restart of the plugin finds again. */
export const memoryFiles = () => {
  const held = new Map<string, unknown>()
  const service = PluginFiles.of({
    file: <A, I>(name: string, spec: FileSpec<A, I>) =>
      Effect.sync((): JsonFile<A> => {
        const read = Effect.sync(() =>
          held.has(name) ? Schema.decodeUnknownSync(spec.schema)(held.get(name)) : spec.empty,
        )
        const write = (value: A) =>
          Effect.sync(() => void held.set(name, Schema.encodeSync(spec.schema)(value)))
        return {
          path: `/data/${name}`,
          read,
          write,
          update: (f) => Effect.map(read, f).pipe(Effect.tap(write)),
        }
      }),
    remove: (name) => Effect.sync(() => void held.delete(name)),
  })
  return { service, held }
}

/** An id of Notion, by a number. */
export const idOfNumber = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
