import {
  type CatalogSnapshot,
  type Launchable,
  launchableIn,
  operationToolName,
} from "@daive/sdk/contracts"
import { Catalog, Runs } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import { KEEPER_TOOLS, KnowledgePlugin } from "../../../shared/index.ts"

/** The agents that write the base: those that name one of the tools they alone get. */

const KEEPER_NAMES: ReadonlySet<string> = new Set(
  KEEPER_TOOLS.map((name) => KnowledgePlugin.tools[name].fullName),
)

type Named = Pick<Launchable, "tools">

const toolsOf = (action: Named): ReadonlyArray<string> =>
  (action.tools ?? []).map(operationToolName)

const isKeeper = (action: Named): boolean => toolsOf(action).some((name) => KEEPER_NAMES.has(name))

/** The agent `name` among what can be launched. */
export const agentIn = (snapshot: CatalogSnapshot, name: string): Launchable | undefined =>
  snapshot.launchables.find(({ subject }) => subject.kind === "agent" && subject.name === name)

/** The catalog as it is now. */
export const catalogNow: Effect.Effect<CatalogSnapshot | null, never, Catalog> = Effect.flatMap(
  Catalog,
  (catalog) => Effect.map(Stream.runHead(catalog.changes), Option.getOrNull),
)

/** How far a run is followed up to the one it is a step of. */
const HOPS = 32

/**
 * Whether the run `run` works for an agent that writes the base, itself or as one of its steps. A
 * run that is gone, or an action nobody knows any more, is told as one: when in doubt, the agent's
 * own work never comes back to it.
 */
export const makeIsKeepersRun: Effect.Effect<
  (run: string | null) => Effect.Effect<boolean>,
  never,
  Catalog | Runs
> = Effect.gen(function* () {
  const catalog = yield* Catalog
  const runs = yield* Runs
  return (run) =>
    Effect.gen(function* () {
      if (run === null) return false
      const snapshot = yield* Effect.provideService(catalogNow, Catalog, catalog)
      let at: string | null = run
      for (let hop = 0; hop < HOPS && at !== null; hop += 1) {
        const found: { readonly parent: string | null; readonly keeper: boolean } | null =
          yield* runs.get(at).pipe(
            Effect.map(({ parent, subject }) => {
              const action = snapshot === null ? null : launchableIn(snapshot, subject)
              return { parent, keeper: action === null || isKeeper(action) }
            }),
            Effect.orElseSucceed(() => null),
          )
        if (found === null || found.keeper) return true
        at = found.parent
      }
      return false
    })
})
