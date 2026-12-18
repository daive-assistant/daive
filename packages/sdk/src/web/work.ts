import { Effect, Stream } from "effect"
import { Atom } from "effect/reactivity"
import { keyedAfter, type WorkNode, type WorkRoot } from "../contracts/index.ts"
import { DaiveClient, reconnecting } from "./client.ts"

const NO_NODES: ReadonlyMap<string, WorkNode> = new Map()

const byKey = Atom.family((key: string) =>
  DaiveClient.runtime.atom(
    reconnecting(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchWork", { root: JSON.parse(key) as WorkRoot })
        }),
      ),
    ).pipe(
      Stream.scan(
        (): ReadonlyMap<string, WorkNode> => NO_NODES,
        (held, change) => keyedAfter(held, change),
      ),
    ),
    { initialValue: NO_NODES },
  ),
)

/**
 * The nodes of the tree of work under `root` (`WatchWork`), by id: each change folded onto what was
 * held (`keyedAfter`), a reset forgetting it, so that a stream subscribed again starts right.
 */
export const workAtom = (root: WorkRoot) => byKey(JSON.stringify(root))
