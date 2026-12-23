import { Schema, type Scope, type Stream } from "effect"
import { Text } from "../contracts/index.ts"
import type { RowRef } from "./Store.ts"

/**
 * A channel: a connection a plugin opens to its service, on which the service says at once what
 * changed. It carries signals, never rows: what a signal names is read again by the data source's
 * own reader, which stays the only one to write and to tell.
 *
 * The plugin declares it (`channels` of `defineStore`) and gives its reader (`Store.channel`),
 * which knows how to talk to the service: the core opens it, opens it again when it falls, spaces
 * the tries, and shows how it goes. A plugin holds no connection by itself.
 */

/**
 * What a connection of a channel says. Nothing else of what the service sent goes further: not a
 * word of it reaches an event, a notice nor Claude.
 */
export type ChannelSignal =
  /**
   * The service said the connection works. `alone: false`: another connection shares the signals,
   * so that this one may miss some.
   */
  | { readonly _tag: "Opened"; readonly alone: boolean }
  /**
   * Read this again: these rows of the instance `key` of the source `source`. No row: the whole
   * instance; no key: every open instance of the source. A source the channel does not declare is
   * not read.
   */
  | {
      readonly _tag: "Ring"
      readonly source: string
      readonly key?: string
      readonly rows?: ReadonlyArray<RowRef>
    }
  /** Still there, nothing new. */
  | { readonly _tag: "Alive" }

/**
 * A channel that did not open, or fell:
 * - `lost`: the network, or the service: opened again, later each time.
 * - `limited`: the service asks to wait, `retryAfterMs` when it said how long.
 * - `refused`: its token or its rights are not enough: not tried again before a setting or a
 *   secret of the plugin changes, or before I reconnect it.
 * - `notSetUp`: a setting it needs is missing: no error, and it waits the same way.
 *
 * `message` is by reference only, as `SourceFailed`'s: never an address, a token nor what the
 * service answered. The address of a connection is a secret when it carries a ticket.
 */
export class ChannelFailed extends Schema.TaggedError<ChannelFailed>()("ChannelFailed", {
  message: Text,
  reason: Schema.Literals(["lost", "refused", "limited", "notSetUp"]),
  retryAfterMs: Schema.optionalKey(Schema.Number),
}) {}

/** How a channel is opened and listened to: the code beside its declaration. */
export interface ChannelReader {
  /**
   * One connection, from its opening to its end, run again for each. It says `Opened` within
   * 30 seconds, or it is taken for lost. Ending without a failure is the service asking to come
   * back: another connection is opened at once.
   *
   * ```ts
   * yield* store.channel("socket", {
   *   connect: Stream.unwrap(
   *     Effect.gen(function* () {
   *       const url = yield* openConnection // through HttpClient, its token from the vault
   *       return signalsOf(yield* Socket.makeWebSocket(url))
   *     }),
   *   ),
   * })
   * ```
   */
  readonly connect: Stream.Stream<ChannelSignal, ChannelFailed, Scope.Scope>
  /**
   * How long an open connection may say nothing (`Alive` included) before it is taken for lost.
   * Only when the service promises to speak that often.
   */
  readonly quietMs?: number
}
