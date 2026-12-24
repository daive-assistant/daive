import { PluginManifest } from "@daive/sdk/contracts"
import * as Sdk from "@daive/sdk/server"
import { Context, Effect, Option } from "effect"
import { PluginEnvFactory } from "../../../src/server/plugins/index.ts"

/** What the core gives the layer of a plugin of the manifest `manifest`, whose files are in `directory`. */
export const envOf = (
  manifest: { readonly id: string } & Partial<Pick<PluginManifest, "actionKinds" | "reads">>,
  directory = "/nowhere",
) =>
  Effect.gen(function* () {
    const factory = Option.getOrThrow(yield* Effect.serviceOption(PluginEnvFactory))
    return yield* factory.make(
      {
        manifest: new PluginManifest({ name: manifest.id, description: "", ...manifest }),
        directory,
        entries: {},
        options: {},
      },
      yield* Effect.scope,
      { settings: [], notices: [], events: [], store: null, tools: [] },
    )
  })

/** The `Sessions` facade the plugin `id` is given, as its layer receives it; `kinds`: its manifest's. */
export const facadeOf = (id: string, kinds: ReadonlyArray<string> = []) =>
  Effect.map(envOf({ id, ...(kinds.length === 0 ? {} : { actionKinds: kinds }) }), (env) =>
    Context.get(env, Sdk.Sessions),
  )
