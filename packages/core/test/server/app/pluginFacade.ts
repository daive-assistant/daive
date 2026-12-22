import { PluginManifest } from "@daive/sdk/contracts"
import * as Sdk from "@daive/sdk/server"
import { Context, Effect, Option } from "effect"
import { PluginEnvFactory } from "../../../src/server/plugins/index.ts"

/** The `Sessions` facade the plugin `id` is given, as its layer receives it; `kinds`: its manifest's. */
export const facadeOf = (id: string, kinds: ReadonlyArray<string> = []) =>
  Effect.gen(function* () {
    const factory = Option.getOrThrow(yield* Effect.serviceOption(PluginEnvFactory))
    const env = yield* factory.make(
      {
        manifest: new PluginManifest({
          id,
          name: id,
          description: "",
          ...(kinds.length === 0 ? {} : { actionKinds: kinds }),
        }),
        directory: "/nowhere",
        entries: {},
        options: {},
      },
      yield* Effect.scope,
      { settings: [], notices: [], events: [], store: null, tools: [] },
    )
    return Context.get(env, Sdk.Sessions)
  })
