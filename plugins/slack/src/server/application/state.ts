import { type Connection, PluginSettings, Store } from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import { missingScopesOf, SlackPlugin, type SlackState } from "../../shared/index.ts"
import type { SlackConnection } from "../adapters/web.ts"
import { readCursor } from "./live.ts"

/** Whether Slack is connected, as whom, and what the app may do: at once, then on every change. */
export const makeState = (
  connection: Connection<SlackConnection>,
): Effect.Effect<Stream.Stream<SlackState>, never, PluginSettings | Store> =>
  Effect.gen(function* () {
    const settings = yield* PluginSettings
    const store = yield* Store

    const now: Effect.Effect<SlackState> = Effect.gen(function* () {
      const { url, allowWrites } = yield* settings.read(SlackPlugin.settings)
      const userToken = (yield* connection.optional) !== null
      const appToken = (yield* settings.secret(SlackPlugin.settings.appToken)) !== null
      const cursor = userToken ? yield* readCursor : null
      const scopes = cursor?.scopes ?? []
      return {
        url,
        userToken,
        appToken,
        who: cursor === null ? null : { space: cursor.space, me: cursor.me },
        scopes,
        missing: missingScopesOf(scopes, { post: allowWrites }),
        writes: allowWrites,
      }
    }).pipe(Effect.provideService(Store, store))

    return Stream.mergeAll(
      [
        Stream.map(store.watch({ kind: "cursor" }), () => undefined),
        Stream.map(settings.changes, () => undefined),
        Stream.map(settings.secretsChanges, () => undefined),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.debounce("50 millis"),
      Stream.mapEffect(() => now),
      Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    )
  })
