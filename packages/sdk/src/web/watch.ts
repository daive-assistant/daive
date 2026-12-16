import { type Cause, Effect, Stream } from "effect"
import type { AsyncResult, Atom, AtomRpc } from "effect/reactivity"
import type { Rpc, RpcClient, RpcClientError } from "effect/rpc"
import { reconnecting } from "./client.ts"

/** What a call of the RPC `Current` gives on a client: a stream for a `Watch…`. */
type Called<Current> = RpcClient.RpcClient.Result<
  Current,
  RpcClientError.RpcClientError,
  false,
  false
>

/** The stream of the `Watch…` RPC `Current`, needing the client `Self`. */
export type Watched<Current, Self> =
  Called<Current> extends Stream.Stream<infer A, infer E, infer R>
    ? Stream.Stream<A, E, R | Self>
    : never

/** What the `Watch…` RPC `Current` emits. */
export type WatchedValue<Current> =
  Called<Current> extends Stream.Stream<infer A, infer _E, infer _R> ? A : never

/** How the `Watch…` RPC `Current` fails. */
export type WatchedError<Current> =
  Called<Current> extends Stream.Stream<infer _A, infer E, infer _R> ? E : never

/**
 * The stream of the `Watch…` RPC `tag` of `client` (`DaiveClient` or a `pluginClient`), once. Wrap
 * it in `reconnecting` with what folds it, as the server replays on every subscription:
 * `Client.runtime.atom(reconnecting(watchStream(Client, "WatchLog", { id }).pipe(Stream.scan(…))))`.
 * Without a fold, `watchAtom` says it in one line.
 */
export const watchStream = <
  Self,
  Id extends string,
  Rpcs extends Rpc.Any,
  const Tag extends Rpcs["_tag"],
>(
  client: AtomRpc.AtomRpcClient<Self, Id, Rpcs>,
  tag: Tag,
  payload: Rpc.PayloadConstructor<Rpc.ExtractTag<Rpcs, Tag>>,
): Watched<Rpc.ExtractTag<Rpcs, Tag>, Self> =>
  Stream.unwrap(
    Effect.gen(function* () {
      const call = yield* client
      return call(tag, payload) as unknown as Stream.Stream<unknown, unknown, unknown>
    }),
  ) as never

/**
 * The atom of the `Watch…` RPC `tag` of `client` (`DaiveClient` or a `pluginClient`): what it
 * emits last, subscribed when the atom is read and again once the connection is back.
 * `watchAtom(TodoClient, "WatchList", undefined)`; pipe `Atom.keepAlive` to keep it across pages,
 * wrap it in `Atom.family` for a payload per key.
 */
export const watchAtom = <
  Self,
  Id extends string,
  Rpcs extends Rpc.Any,
  const Tag extends Rpcs["_tag"],
>(
  client: AtomRpc.AtomRpcClient<Self, Id, Rpcs>,
  tag: Tag,
  payload: Rpc.PayloadConstructor<Rpc.ExtractTag<Rpcs, Tag>>,
  options?: { readonly initialValue?: WatchedValue<Rpc.ExtractTag<Rpcs, Tag>> },
): Atom.Atom<
  AsyncResult.AsyncResult<
    WatchedValue<Rpc.ExtractTag<Rpcs, Tag>>,
    WatchedError<Rpc.ExtractTag<Rpcs, Tag>> | Cause.NoSuchElementError
  >
> =>
  client.runtime.atom(
    reconnecting(watchStream(client, tag, payload) as Stream.Stream<unknown, unknown, Self>),
    options as { readonly initialValue?: unknown },
  ) as never
