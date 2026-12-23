import {
  type Connection,
  type DataSourceHandle,
  type RemoteError,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { Effect, Option, Schema, type Scope, Stream } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { ChannelRow, CURSOR_ID, CursorRow, LIVE_KEY, type LiveParams } from "../../shared/index.ts"
import type { SlackConnection, SlackWeb } from "../adapters/web.ts"
import { ChannelsAnswer, channelRowOf, channelTypesOf } from "../domain/answers.ts"
import { MISSING_SCOPE } from "../domain/errors.ts"

/** How often the channels I am in are asked for again: what happens in them never is. */
const EVERY_MS = 10 * 60_000

const decodeChannel = Schema.decodeUnknownOption(ChannelRow)
const decodeCursor = Schema.decodeUnknownOption(CursorRow)

/** The cursor's row, or `null` before the first read. */
export const readCursor: Effect.Effect<CursorRow | null, never, Store> = Effect.gen(function* () {
  const row = yield* (yield* Store).get("cursor", CURSOR_ID)
  return Option.getOrNull(Option.flatMap(row, ({ data }) => decodeCursor(data)))
})

/**
 * The source `live`: where I am, who I am there and the channels I am in, read whole. Open while
 * the user token is set, read again when the connection may have changed.
 */
export const makeLive = (parts: {
  readonly web: SlackWeb
  readonly connection: Connection<SlackConnection>
}): Effect.Effect<DataSourceHandle<LiveParams>, never, Store | Scope.Scope> =>
  Effect.gen(function* () {
    const { web, connection } = parts
    const store = yield* Store

    /** `users.conversations` asks for `channels:read` whatever it lists. */
    const failedOf = (error: RemoteError) =>
      error.code === MISSING_SCOPE
        ? new SourceFailed({
            message: M.text("scope.missing", { scope: "channels:read" }),
            transport: false,
          })
        : connection.sourceFailedOf(error)

    const source = yield* store.source<LiveParams>("live", {
      read: (_, { known }) =>
        Effect.gen(function* () {
          const slack = yield* connection.current.pipe(
            Effect.mapError(({ message }) => new SourceFailed({ message, transport: false })),
          )
          const held = new Map(
            (yield* known("channel")).flatMap((row) =>
              Option.toArray(decodeChannel(row.data)).map(
                (data) => [String(row.id), data] as const,
              ),
            ),
          )
          const cursor = Option.getOrNull(
            Option.flatMap(Option.fromUndefinedOr((yield* known("cursor"))[0]), ({ data }) =>
              decodeCursor(data),
            ),
          )
          const identity = yield* web.identity(slack).pipe(Effect.mapError(failedOf))
          const { pages, truncated } = yield* web
            .pages(
              slack,
              "users.conversations",
              { types: channelTypesOf(identity.scopes), exclude_archived: true },
              ChannelsAnswer,
            )
            .pipe(Effect.mapError(failedOf))
          const found = pages.flatMap((page) => page.channels)
          return {
            // Cut short, the list does not say what I left.
            full: !truncated,
            rows: {
              channel: found.map((one) => ({
                id: one.id,
                data: channelRowOf(one, held.get(one.id)),
              })),
              cursor: [{ id: CURSOR_ID, data: { ...identity, heardAt: cursor?.heardAt ?? null } }],
            },
          }
        }),
    })

    const follow = Effect.gen(function* () {
      const slack = yield* connection.optional
      if (slack === null) return yield* source.close(LIVE_KEY)
      yield* source.open(LIVE_KEY, { url: slack.url }, { everyMs: EVERY_MS })
    })
    yield* follow
    yield* connection.changes.pipe(
      Stream.runForEach(() => Effect.andThen(follow, source.refresh(LIVE_KEY))),
      Effect.forkScoped,
    )
    return source
  })
