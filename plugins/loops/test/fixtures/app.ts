/**
 * What the loops' tests run on: the sandbox of a project that lists the plugin alone, seeded
 * `ready` (the shop whose 14 tests fail), with the scripted Claude of its entry; and what they read.
 */
import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxScripted,
  SandboxTestApp,
  until,
} from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  hereOf,
  NO_CHOICES,
  plan,
  type Run,
  type Session,
  subjectKey,
  type Value,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { Effect, Schedule } from "effect"
import { CHECK, roundEnds, SHOP, UNTIL } from "../../src/sandbox/index.ts"
import { LOOP_KIND } from "../../src/server/index.ts"
import { LoopsPlugin, type LoopView, type Round } from "../../src/shared/index.ts"

/** A project that lists the loops plugin alone, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("./loops", import.meta.url))

export const SUBJECT = { kind: LOOP_KIND, name: "new" } as const

/** The loops plugin beside Outsider, whose tool gives every session text written outside. */
export const OUTSIDE_PROJECT = fileURLToPath(new URL("./outside", import.meta.url))

/** The test `body` on the sandbox of `project` (the loops' own), seeded `ready`, on a home of its own. */
export const onReady = <A, E, R>(body: Effect.Effect<A, E, R>, project = PROJECT) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project, seed: "ready" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/**
 * The test `body` on the sandbox of the project started on `home` (seeded `ready` when new): a
 * Daive stopped then started again on the same home, as after a restart.
 */
export const onHome = <A, E, R>(home: string, body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready", home })),
    Effect.scoped,
    Effect.scoped,
  )

/** The workspace `shop` the plugin's seed adds. */
export const shop = Effect.gen(function* () {
  const core = yield* coreClient
  const all = yield* until(core.WatchWorkspaces(), (list) => list.some((one) => one.name === SHOP))
  const found = all.find((one) => one.name === SHOP)
  if (found === undefined) return yield* Effect.die("the shop is not there")
  return found
})

/**
 * Launches a loop on the shop, as the launch dialog does, with `inputs`: its run's id. With
 * `from`, my launch from that session's composer (`Here` is its folder).
 */
export const launch = (
  inputs: Readonly<Record<string, Value>>,
  from?: Session,
  /** The loop launched: the unnamed one, or one I keep. */
  name: string = SUBJECT.name,
) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const wanted = subjectKey({ ...SUBJECT, name })
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === wanted),
    )
    const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === wanted)
    if (launchable === undefined) return yield* Effect.die("a loop is not launchable")
    const workspace = yield* shop
    const targets = yield* core.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace.id }] })
    const here = from === undefined ? undefined : hereOf(from)
    const planned = plan({
      launchable,
      targets: targets.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* until(core.WatchWorkspaces(), (all) => all.length > 0),
      reads: {},
      choices: { ...NO_CHOICES, inputs },
      ...(here === undefined ? {} : { here }),
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    if (from === undefined) return (yield* core.Launch({ request: planned.request })).run.id
    const request = { ...planned.request, session: from.id }
    return (yield* core.Launch({ request, tell: "next" })).run.id
  })

export const TESTS_PASS = { goal: "Make the unit tests pass.", check: CHECK, until: UNTIL }

/** The run `id`, once `test` holds. */
export const runUntil = (id: string, test: (run: Run) => boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    return yield* until(core.WatchRun({ id }), test, "60 seconds")
  })

/** The loop of the run `id`, once `test` holds. */
export const loopUntil = (id: string, test: (loop: LoopView) => boolean) =>
  Effect.gen(function* () {
    const loops = yield* pluginClient(LoopsPlugin)
    const found = yield* until(
      loops.WatchLoopRun({ run: id }),
      (loop) => loop !== null && test(loop),
      "60 seconds",
    )
    if (found === null) return yield* Effect.die("no loop")
    return found
  })

export const roundsOf = (loop: LoopView | null): ReadonlyArray<Round> =>
  (loop?.beats ?? []).filter((beat): beat is Round => beat._tag === "Round")

/** What each round measured, round 0 first. */
export const valuesOf = (loop: LoopView | null) =>
  roundsOf(loop).map((one) => one.measure?.value ?? null)

/** Once a scripted turn holds on `round-ends`. */
export const held = Effect.gen(function* () {
  const hub = yield* SandboxScripted
  yield* Effect.sync(() => hub.waitedFor.includes(roundEnds.name)).pipe(
    Effect.repeat({ until: (waits) => waits, schedule: Schedule.spaced("20 millis") }),
    Effect.timeout("30 seconds"),
  )
})
