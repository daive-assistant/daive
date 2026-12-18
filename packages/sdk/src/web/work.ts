import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { keyedAfter, WorkNode, type WorkRoot } from "../contracts/index.ts"
import { DaiveClient, reconnecting } from "./client.ts"
import { childrenIn, sameIds, treeOf, type WorkShape } from "./workTreeModel.ts"

const NO_NODES: ReadonlyMap<string, WorkNode> = new Map()
const NO_SHAPE: WorkShape = new Map()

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
      // The seed is not what the server said: the tree is read once its first reset came.
      Stream.drop(1),
    ),
  ),
)

/**
 * The nodes of the tree of work under `root` (`WatchWork`), by id: each change folded onto what was
 * held (`keyedAfter`), a reset forgetting it, so that a stream subscribed again starts right.
 * Initial until the server's first reset.
 */
export const workAtom = (root: WorkRoot) => byKey(JSON.stringify(root))

/** The nodes a result holds: its value, or the last one read before it failed. */
const nodesOf = (
  result: AsyncResult.AsyncResult<ReadonlyMap<string, WorkNode>, unknown>,
): ReadonlyMap<string, WorkNode> | null => {
  if (AsyncResult.isSuccess(result)) return result.value
  if (AsyncResult.isFailure(result)) {
    return Option.match(result.previousSuccess, {
      onNone: () => null,
      onSome: (success) => success.value,
    })
  }
  return null
}

const shapeByKey = Atom.family((key: string) =>
  Atom.make((get): WorkShape => {
    const nodes = nodesOf(get(byKey(key)))
    return nodes === null ? NO_SHAPE : treeOf(nodes.values())
  }),
)

const readByKey = Atom.family((key: string) =>
  Atom.make((get): "reading" | "ready" | "failed" => {
    const result = get(byKey(key))
    if (AsyncResult.isInitial(result)) return "reading"
    return nodesOf(result) === null ? "failed" : "ready"
  }),
)

/**
 * Where a tree of work stands: `reading` until its first reset, `failed` when it could not be
 * read (nothing read before), `ready` otherwise. Changes only when that does.
 */
export const workReadAtom = (root: WorkRoot): Atom.Atom<"reading" | "ready" | "failed"> =>
  readByKey(JSON.stringify(root))

const sameNode = Schema.toEquivalence(WorkNode)

const SEP = "\u0000"

const nodeByKey = Atom.family((key: string) => {
  const at = key.indexOf(SEP)
  const root = key.slice(0, at)
  const id = key.slice(at + 1)
  return Atom.make((get): WorkNode | null => nodesOf(get(byKey(root)))?.get(id) ?? null).pipe(
    Atom.withEquality(
      (a: WorkNode | null, b: WorkNode | null) =>
        a === b || (a !== null && b !== null && sameNode(a, b)),
    ),
  )
})

/**
 * One node of the tree under `root`, or `null` when it is not there: the very object it was
 * while it does not change, so a row that reads it is drawn again only when its node moves.
 */
export const workNodeAtom = (root: WorkRoot, id: string): Atom.Atom<WorkNode | null> =>
  nodeByKey(`${JSON.stringify(root)}${SEP}${id}`)

const childrenByKey = Atom.family((key: string) => {
  const at = key.indexOf(SEP)
  const root = key.slice(0, at)
  const parent = at === key.length - 1 ? null : key.slice(at + 1)
  return Atom.make((get) => childrenIn(get(shapeByKey(root)), parent)).pipe(
    Atom.withEquality(sameIds),
  )
})

/**
 * The ids under `parent` (`null`: the roots) in the tree under `root`, in the order they started
 * (a missing or looping parent puts its node at the root, once); the same array while they do
 * not change.
 */
export const workChildrenAtom = (
  root: WorkRoot,
  parent: string | null,
): Atom.Atom<ReadonlyArray<string>> => childrenByKey(`${JSON.stringify(root)}${SEP}${parent ?? ""}`)
