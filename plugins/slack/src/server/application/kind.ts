import { entityRefOf, TargetMissing, type WorkspaceChoice } from "@daive/sdk/contracts"
import {
  Catalog,
  type DataSourceHandle,
  type Row,
  Store,
  type TargetKind,
  targetKind,
} from "@daive/sdk/server"
import { Effect, Option, Schema, type Scope, Stream } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import {
  CHANNEL,
  ChannelRow,
  CursorRow,
  channelRoute,
  type LiveParams,
  SlackPlugin,
  type Watch,
} from "../../shared/index.ts"
import { CLOCKS_MS } from "./history.ts"
import type { Watches } from "./Watches.ts"

/** A channel I follow: its row, my watch of it, and where Slack shows it. */
export interface FollowedChannel {
  readonly id: string
  readonly row: ChannelRow
  readonly watch: Watch
  readonly url: string | null
}

const decodeChannel = Schema.decodeUnknownOption(ChannelRow)
const decodeCursor = Schema.decodeUnknownOption(CursorRow)

/** The channels of `rows` I follow. One I left is no target, whatever its watch says. */
const followedIn = (
  rows: ReadonlyArray<Row>,
  cursor: Row | undefined,
  watches: ReadonlyMap<string, Watch>,
): ReadonlyArray<FollowedChannel> => {
  const space = cursor === undefined ? null : Option.getOrNull(decodeCursor(cursor.data))?.space
  return rows
    .flatMap(({ id, data }) => {
      const watch = watches.get(String(id))
      const row = watch === undefined ? null : Option.getOrNull(decodeChannel(data))
      return watch === undefined || row === null
        ? []
        : [
            {
              id: watch.channel,
              row,
              watch,
              url: space ? `${space.url}archives/${watch.channel}` : null,
            },
          ]
    })
    .toSorted((a, b) => a.row.name.localeCompare(b.row.name))
}

/** What `text` names among `channels`: by its id, its `#name`, or its address in Slack. Pure. */
export const channelNamed = (
  channels: ReadonlyArray<FollowedChannel>,
  text: string,
): FollowedChannel | undefined => {
  const named = text.trim().replace(/\/$/, "")
  return channels.find(
    ({ id, row, url }) => named === id || named === `#${row.name}` || named === url,
  )
}

/** Whether `text` may name a channel, by what `channelNamed` knows one by, whichever they are. Pure. */
const mayNameChannel = (text: string): boolean =>
  /^(#.+|[CG][A-Z0-9]+|https?:\/\/[^\s/]+\/archives\/[CG][A-Z0-9]+\/?)$/.test(text.trim())

/** The channel kind's targets: those of now, and one by its id. */
export interface FollowedChannels {
  readonly now: Effect.Effect<ReadonlyArray<FollowedChannel>>
  readonly changes: Stream.Stream<ReadonlyArray<FollowedChannel>>
}

export const makeFollowed = (watches: Watches): Effect.Effect<FollowedChannels, never, Store> =>
  Effect.gen(function* () {
    const store = yield* Store
    return {
      now: Effect.gen(function* () {
        const [cursor] = yield* store.rows({ kind: "cursor" })
        return followedIn(yield* store.rows({ kind: CHANNEL }), cursor, watches.now().watches)
      }),
      changes: Stream.zipLatestAll(
        store.watch({ kind: CHANNEL }),
        store.watch({ kind: "cursor" }),
        watches.changes,
      ).pipe(
        Stream.map(([rows, [cursor], list]) => followedIn(rows, cursor, list.watches)),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      ),
    }
  })

/**
 * The kind `slack.channel` of the catalog: the channels I follow, and no other. Its `brief` is what
 * Claude wrote of it last, from what my colleagues wrote, or people of another organization when
 * the channel is shared with one. No field holds a message: an input read at launch is written in
 * the run's file, and Claude reads the messages by `read_channel`.
 *
 * Its targets are published by the plugin rather than read by the core from the rows: a watch, which
 * says the folder and the brief, is a file and not a row.
 */
export const channelKind = (input: {
  readonly followed: FollowedChannels
  readonly source: DataSourceHandle<LiveParams>
}): TargetKind<FollowedChannel> =>
  targetKind<FollowedChannel>({
    kind: CHANNEL,
    label: M.text("kind.channel"),
    plural: M.text("kind.channels"),
    modelName: "Slack channel",
    trust: "team",
    fields: {
      brief: {
        type: "markdown",
        label: M.text("field.brief"),
        description:
          "The last brief Claude wrote of the channel, as Markdown, or null before the first one.",
        trust: "team",
        // Read when a run starts: the brief of then, and no weight on every snapshot.
        read: ({ watch }) => Effect.succeed(watch.brief?.text ?? null),
      },
      read_to: {
        type: "date",
        label: M.text("field.readTo"),
        description:
          "Until when the channel was read for its brief, or a little before: what was written since may be new. Null before the first one.",
        trust: "own",
      },
    },
    identify: ({ id, row, url }) => ({
      id,
      label: `#${row.name}`,
      title: `#${row.name}`,
      url,
      href: channelRoute(id),
      name: row.name,
    }),
    values: ({ watch }) => ({
      // From this machine's clock, given to Slack's: read twice, a message changes nothing.
      read_to: watch.brief === null ? null : new Date(watch.brief.readTo - CLOCKS_MS).toISOString(),
    }),
    outside: ({ row }) => row.shared,
    resolve: (id) =>
      Effect.flatMap(input.followed.now, (channels) => {
        const found = channels.find((one) => one.id === id)
        return found === undefined
          ? Effect.fail(
              new TargetMissing({
                ref: entityRefOf(SlackPlugin.id, CHANNEL, id),
                message: M.text("kind.notFollowed"),
              }),
            )
          : Effect.succeed(found)
      }),
    // The catalog asks it of every address someone writes: the rows are read for few of them.
    parse: (text) =>
      !mayNameChannel(text)
        ? Effect.succeed(null)
        : Effect.map(input.followed.now, (channels) => {
            const found = channelNamed(channels, text)
            return found === undefined ? null : entityRefOf(SlackPlugin.id, CHANNEL, found.id)
          }),
    workspaceFor: ({ watch }, workspaces): WorkspaceChoice =>
      workspaces.some((one) => one.id === watch.workspace)
        ? { _tag: "Found", workspace: watch.workspace }
        : { _tag: "Nowhere", reason: M.text("kind.noFolder") },
    refresh: () => input.source.refresh(),
  })

/** Registers the kind and publishes its targets, for as long as the plugin is loaded. */
export const registerKind = (
  input: Parameters<typeof channelKind>[0],
): Effect.Effect<void, never, Catalog | Scope.Scope> =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind(channelKind(input))
    yield* catalog.publish(CHANNEL, input.followed.changes)
  })
