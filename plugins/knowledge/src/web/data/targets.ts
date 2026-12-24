import type { TargetRef, Text } from "@daive/sdk/contracts"
import { DaiveClient, type PaletteProvider } from "@daive/sdk/web"
import { Effect } from "effect"
import { type AsyncResult, Atom, AtomRegistry } from "effect/reactivity"

/** Something of my tools I may pick: what it is, and its words. */
export interface FoundTarget {
  readonly ref: TargetRef
  readonly label: string
  readonly title: string
  /** It is what was typed: its reference or its address. */
  readonly exact: boolean
}

const parsedAtom = Atom.family((text: string) =>
  DaiveClient.runtime.atom(
    Effect.gen(function* () {
      const client = yield* DaiveClient
      return yield* client("ListParsedTargets", { text })
    }),
  ),
)

/** How long a tool may take to answer a search: the others are not made to wait for it. */
const SEARCH_AT_MOST = "4 seconds"

/**
 * What my tools have under `typed`, of the kinds `kinds`: a reference or an address I paste, then
 * what the palette of each plugin finds by its words. A plugin that fails hides none of the others.
 */
export const findTargets = (
  registry: AtomRegistry.AtomRegistry,
  providers: ReadonlyArray<PaletteProvider>,
  typed: string,
  kinds: ReadonlySet<string>,
  textOf: (text: Text) => string,
  signal: AbortSignal,
): Promise<ReadonlyArray<FoundTarget>> => {
  const query = typed.trim()
  if (query === "" || kinds.size === 0) return Promise.resolve([])
  const read = <A>(atom: Atom.Atom<AsyncResult.AsyncResult<ReadonlyArray<A>, unknown>>) =>
    // Its first answer: a plugin may follow its rows, and such an atom waits for as long as it is read.
    AtomRegistry.getResult(registry, atom).pipe(
      Effect.timeout(SEARCH_AT_MOST),
      Effect.catchCause(() => Effect.succeed<ReadonlyArray<A>>([])),
    )
  const found = Effect.gen(function* () {
    const parsed = yield* read(parsedAtom(query))
    const named = yield* Effect.forEach(
      providers.filter((one) => (one.minQuery ?? 0) <= query.length),
      (one) => read(one.search(query)),
      { concurrency: "unbounded" },
    )
    const say = (text: Text | string) => (typeof text === "string" ? text : textOf(text))
    const all: ReadonlyArray<FoundTarget> = [
      ...parsed.map(({ ref, label, title }) => ({ ref, label, title, exact: true })),
      ...named.flat().flatMap(({ target, title, meta }) =>
        target === undefined
          ? []
          : [
              {
                ref: target,
                label: meta === undefined ? "" : say(meta),
                title: say(title),
                exact: false,
              },
            ],
      ),
    ]
    return all.filter(
      ({ ref }, i) =>
        kinds.has(ref.kind) &&
        all.findIndex((one) => one.ref.kind === ref.kind && one.ref.id === ref.id) === i,
    )
  })
  return Effect.runPromise(found, { signal })
}
