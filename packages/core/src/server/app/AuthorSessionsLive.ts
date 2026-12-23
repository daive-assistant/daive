import { CORE_SOURCE } from "@daive/sdk/contracts"
import * as Sdk from "@daive/sdk/server"
import { Effect, Layer, SubscriptionRef } from "effect"
import { RunStore } from "../runs/index.ts"
import { HeldSessions } from "../sessions/index.ts"
import { Preferences } from "../settings/index.ts"
import { pluginSessionsOf } from "./pluginSessions.ts"

/**
 * The sessions the core's authors (of my schemas, of my events, of a new space) open and follow:
 * the facade a plugin's author gets, held by the core itself, so that it is bounded the same
 * (`pluginSessionsOf`).
 */
export const AuthorSessionsLive = Layer.effect(
  Sdk.Sessions,
  Effect.gen(function* () {
    const held = yield* HeldSessions
    const runs = yield* RunStore
    const preferences = yield* Preferences
    return pluginSessionsOf(CORE_SOURCE, {
      held,
      runOf: (run) => Effect.map(SubscriptionRef.get(runs.runs), (all) => all.get(run)),
      ownerOfKind: () => Effect.succeed(undefined),
      mine: Effect.map(preferences.get, (now) => now.sessions.permissionMode),
    })
  }),
)
