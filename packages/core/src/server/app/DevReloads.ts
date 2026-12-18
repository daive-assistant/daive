import { isUnderWay, worksInBackground } from "@daive/sdk/contracts"
import { Effect, Layer, Stream, SubscriptionRef } from "effect"
import {
  ownPluginsOf,
  type ProjectDescriptor,
  type ReloadAsked,
  type Reloaded,
} from "../../project/index.ts"
import { DevChannel } from "../platform/index.ts"
import { DynamicImportLoader, type PluginLoader, Plugins, type Swap } from "../plugins/index.ts"
import { RunStore } from "../runs/index.ts"
import { HeldSessions } from "../sessions/index.ts"

/**
 * How many swaps the server makes before the next one asked while nothing works starts it again
 * instead: Node never frees a module it imported, and each version of a plugin stays in memory.
 * A choice, not a measure; never in the middle of a turn or a run.
 */
export const RENEWALS_BEFORE_REST = 100

/** What the terminal says of `swap`: a whole sentence, or the end of "The server starts again: …". */
export const lineOf = (swap: Swap): string => {
  const { plugin, files, ms, error } = swap
  switch (swap.outcome) {
    case "reloaded":
      return `${plugin} reloaded in ${ms ?? 0} ms${files.length === 0 ? "" : ` (${files.join(", ")})`}.${
        swap.storeChanged
          ? " Its store's declaration changed: its rows are read again in full."
          : ""
      }`
    case "kept":
      return `${plugin} kept its previous version: ${error ?? "it did not load"}.`
    case "held":
      return `${plugin} waits to reload: ${busyOf(swap)}.`
    case "failed":
      return `${plugin} could not load: ${error ?? "it did not load"}. Its pages and tools are off until it loads.`
    case "restart":
      switch (swap.reason) {
        case "dependents":
          return `other plugins use ${plugin} (${swap.dependents.join(", ")})`
        case "memory":
          return `${RENEWALS_BEFORE_REST} reloads since it started, to free their memory`
        default:
          return `${plugin} changed${files.length === 0 ? "" : ` (${files.join(", ")})`}`
      }
  }
}

/** What of a plugin works, as the terminal says it: "1 run of it is working (fix-ci)". */
const busyOf = (swap: Swap): string => {
  const runs = swap.busy.filter((busy) => busy.kind === "run")
  const calls = swap.busy.filter((busy) => busy.kind === "call")
  const parts = [
    runs.length === 0 ? null : `${runs.length} run${runs.length === 1 ? "" : "s"}`,
    calls.length === 0 ? null : `${calls.length} call${calls.length === 1 ? "" : "s"}`,
  ].filter((part) => part !== null)
  const labels = swap.busy.map((busy) => busy.label).join(", ")
  return `${parts.join(" and ")} of it ${swap.busy.length === 1 ? "is" : "are"} working (${labels})`
}

/**
 * What a watched server does with what its `daive` command asks (`DevChannel`): each batch of
 * changed plugins is swapped by the host (`Plugins.reload`), and what came of each goes back to
 * the command, with the line its terminal prints. Past `RENEWALS_BEFORE_REST` swaps, a batch asked
 * while no session works (in a turn or in its background) and no run prepares or runs is answered
 * with a restart, which frees the memory of the past versions, without a swap. A swap the command
 * did not ask for (my Reload on the Plugins page, a held swap made once what held it ended) is told
 * to it unasked (`id: null`), so that its terminal says it too; never as a restart. After each swap
 * the log keeps the heap's size, so that what a version costs can be read. Nothing runs for a
 * server nobody watches.
 */
export const DevReloads = Layer.effectDiscard(
  Effect.gen(function* () {
    const channel = yield* DevChannel
    if (!channel.watched) return
    const plugins = yield* Plugins
    const sessions = yield* HeldSessions
    const runs = yield* RunStore
    let renewals = 0

    /** Each swap, whoever asked it: counted, logged, and told unasked when the command did not ask. */
    const seen = (swap: Swap) =>
      Effect.gen(function* () {
        if (swap.outcome !== "restart" && swap.outcome !== "held") renewals += 1
        yield* Effect.logInfo("A plugin was reloaded").pipe(
          Effect.annotateLogs({
            plugin: swap.plugin,
            outcome: swap.outcome,
            heapUsed: process.memoryUsage().heapUsed,
            renewals,
          }),
        )
        // The command restarts on a restart: only what it asked may make it restart.
        if (swap.by === "change" || swap.outcome === "restart") return
        // A held swap still held was told already.
        if (swap.by === "held" && swap.outcome === "held") return
        yield* channel.tell({
          v: 1,
          type: "reloaded",
          id: null,
          outcomes: [{ plugin: swap.plugin, outcome: swap.outcome, line: lineOf(swap) }],
        })
      })

    /** Whether nothing works: no session in a turn or in its background, no run under way. */
    const calm = Effect.gen(function* () {
      const working = (yield* sessions.list).some(
        (session) => isUnderWay(session.status) || worksInBackground(session),
      )
      if (working) return false
      return ![...(yield* SubscriptionRef.get(runs.runs)).values()].some(
        (run) => run.status === "preparing" || run.status === "running",
      )
    })

    const answer = (asked: ReloadAsked) =>
      Effect.gen(function* () {
        if (renewals >= RENEWALS_BEFORE_REST && (yield* calm)) {
          const line = `${RENEWALS_BEFORE_REST} reloads since it started, to free their memory`
          return yield* channel.tell({
            v: 1,
            type: "reloaded",
            id: asked.id,
            outcomes: asked.plugins.map(({ id }) => ({ plugin: id, outcome: "restart", line })),
          })
        }
        const swaps = yield* plugins.reload(asked.plugins, "change")
        const told: Reloaded = {
          v: 1,
          type: "reloaded",
          id: asked.id,
          outcomes: swaps.map((swap) => ({
            plugin: swap.plugin,
            outcome: swap.outcome,
            line: lineOf(swap),
          })),
        }
        yield* channel.tell(told)
      })

    yield* plugins.swaps.pipe(Stream.runForEach(seen), Effect.forkScoped)
    yield* channel.asked.pipe(Stream.runForEach(answer), Effect.forkScoped)
  }),
)

/**
 * The plugin loader and the channel of a composition root: for a server a `daive` command watches
 * (`watched`, its IPC channel open), a loader that can renew the project's own plugins (their real
 * folders, outside `node_modules`: `ownPluginsOf`) and the channel of this process; else the
 * loader that imports each file once, and no channel. A test gives its own instead.
 */
export const devAdaptersOf = (
  project: Pick<ProjectDescriptor, "plugins">,
  watched: boolean,
): Layer.Layer<PluginLoader | DevChannel> =>
  watched
    ? Layer.merge(
        Layer.unwrap(
          Effect.sync(() =>
            DynamicImportLoader.layerRenewing(
              ownPluginsOf(project)
                .filter((plugin) => plugin.server)
                .map((plugin) => plugin.directory),
            ),
          ),
        ),
        DevChannel.layerProcess,
      )
    : Layer.merge(DynamicImportLoader.layer, DevChannel.none)
