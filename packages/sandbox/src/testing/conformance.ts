/**
 * The proof of a plugin of a remote service (`remoteConformance`): seven cases, each played on the
 * sandbox of a project that lists the plugin, through what the person and the Devtools use (its
 * faults, its cues, the core's RPCs). It tests what depends on the plugin alone: the wait a service
 * asks for, the cadence and the sleep are the core's, tested there once.
 */

import { coreClient } from "@daive/core/testing"
import {
  type DaiveEvent,
  type DataSourceStatus,
  dataSourceId,
  type Notification,
  type RemoteFaultError,
} from "@daive/sdk/contracts"
import type { PluginDeclaration, PluginHandle } from "@daive/sdk/plugin"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { type Duration, Effect, FileSystem, Option, Stream } from "effect"
import { SandboxTestApp, sandboxClient, textKeyOf, until } from "./index.ts"

/** A cue of the plugin's sandbox entry, by its name. */
export interface ConformanceCue {
  readonly name: string
}

export interface RemoteConformanceSpec {
  /** A project that lists the plugin; its sandbox runs on the seed `ready`, which connects it. */
  readonly project: string
  readonly plugin: PluginHandle<string, PluginDeclaration>
  /** The instance of its store the list reads. */
  readonly source: { readonly name: string; readonly key: string }
  /** Cues of the plugin's own sandbox entry. */
  readonly cues: {
    /** The fake holds nothing for the source. */
    readonly empty: ConformanceCue
    /** Args `{ count }`: the fake holds `count` items for the source. */
    readonly many: ConformanceCue
    /**
     * Args `{ text }`: one item changes so that one event with a notice is told; `text` is its
     * free text, written outside.
     */
    readonly change: ConformanceCue
  }
  /** The rows `many` of 200 gives when the plugin reads fewer than 200; 200 by default. */
  readonly cap?: number
}

/** Text written outside, as a colleague may: markup, a mention, a command, a reversed line. */
export const OUTSIDE = "<img src=x onerror=alert(1)> @all /close \u202e"

/** How many items `many` asks for. */
const MANY = 200

/** What a case waits for at most, reading included. */
const CASE_TIMEOUT = 120_000

/**
 * A vitest `describe` with the seven cases a plugin of a remote service passes: it says refused
 * apart from unreachable, a limit apart from a failure, reads nothing and 200 items, keeps its
 * rows across a restart and tells nothing again, tells a change once, and never tells text written
 * outside.
 */
export const remoteConformance = (spec: RemoteConformanceSpec): void => {
  const plugin = spec.plugin.id
  const instance = dataSourceId(plugin, spec.source.name, spec.source.key)
  const cueOf = (cue: ConformanceCue) => `${plugin}/${cue.name}`

  /** The status of the instance, once one passes `test`. */
  const statusWhen = (
    test: (status: DataSourceStatus) => boolean,
    within: Duration.Input = "60 seconds",
  ) =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const all = yield* until(
        core.WatchDataSources(),
        (all) => all.some((one) => one.id === instance && test(one)),
        within,
      )
      const found = all.find((one) => one.id === instance && test(one))
      assert.isDefined(found, `${instance} is read`)
      return found as DataSourceStatus
    })

  /** The instance read once at least, by this sandbox or the one before on its home. */
  const read = statusWhen((one) => one.state === "ok" && one.readAt !== null)

  /** Reads the instance now; answers once the read ended. */
  const refresh = Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.RefreshDataSource({ id: instance })
  })

  /** The events of the plugin kept now, newest first. */
  const events = Effect.gen(function* () {
    const core = yield* coreClient
    const view = yield* core
      .WatchEvents({ filter: { owner: plugin, limit: 500 } })
      .pipe(Stream.runHead, Effect.map(Option.getOrThrow))
    return view.events
  })

  /** The notifications of the plugin kept now. */
  const notifications = Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* core.WatchNotifications().pipe(Stream.runHead, Effect.map(Option.getOrThrow))
    return all.filter((one) => one.source === plugin)
  })

  const happen = (cue: ConformanceCue, args?: unknown) =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxClient
      yield* sandbox.Happen({ cue: cueOf(cue), ...(args === undefined ? {} : { args }) })
    })

  const fault = (error: RemoteFaultError) =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxClient
      yield* sandbox.SetFault({ fault: { _tag: "Remote", plugin, latencyMs: 0, error } })
    })

  const clearFault = Effect.gen(function* () {
    const sandbox = yield* sandboxClient
    yield* sandbox.ClearFault({ fault: { _tag: "Remote", plugin } })
  })

  /** `body` on a sandbox of the project on `home` (a temporary one by default), seeded `ready`. */
  const onSandbox = <A, E, R>(
    body: Effect.Effect<A, E, R>,
    options: { readonly home?: string; readonly vault?: "file" | "memory" } = {},
  ) =>
    body.pipe(
      Effect.provide(SandboxTestApp({ project: spec.project, seed: "ready", ...options })),
      Effect.scoped,
    )

  /** `body` on a sandbox of its own. */
  const played = <A, E, R>(body: () => Effect.Effect<A, E, R>) =>
    onSandbox(Effect.suspend(body)).pipe(Effect.provide(NodeServices.layer))

  describe(`${plugin}, as a remote plugin`, () => {
    it.live(
      "says refused apart from unreachable, and keeps its rows",
      () =>
        played(() =>
          Effect.gen(function* () {
            const first = yield* read
            assert.isAbove(first.rows, 0, "the seed `ready` gives the source rows to read")

            yield* fault({ _tag: "Status", status: 401, retryAfterSeconds: null })
            yield* refresh
            const refused = yield* statusWhen((one) => one.state === "failing")
            const refusedKey = textKeyOf(refused.message)
            assert.isNotNull(refusedKey, "a refusal says why, by a key of its messages")
            assert.strictEqual(refused.rows, first.rows, "what it held stays while it is refused")

            yield* fault({ _tag: "Unreachable" })
            yield* refresh
            const unreachable = yield* statusWhen(
              (one) => one.state === "failing" && textKeyOf(one.message) !== refusedKey,
            )
            assert.isNotNull(textKeyOf(unreachable.message))
            assert.notStrictEqual(
              textKeyOf(unreachable.message),
              refusedKey,
              "a service that does not answer is not one that refuses the token",
            )
            assert.strictEqual(unreachable.rows, first.rows, "what it held stays while it fails")
          }),
        ),
      CASE_TIMEOUT,
    )

    it.live(
      "says the service limits it, not that it failed",
      () =>
        played(() =>
          Effect.gen(function* () {
            const first = yield* read
            // A second: clearing the fault does not open the door, as with a real service.
            yield* fault({ _tag: "Status", status: 429, retryAfterSeconds: 1 })
            yield* refresh
            const limited = yield* statusWhen(
              (one) => one.state !== "reading" && one.state !== "ok",
            )
            assert.strictEqual(limited.state, "limited", "a limit is not a failure")
            assert.isNull(limited.failingSince, "nothing failed")
            assert.isNotNull(limited.nextAt, "it says when it reads next")
            assert.strictEqual(limited.rows, first.rows, "what it held stays")

            yield* clearFault
            yield* Effect.sleep("1100 millis")
            yield* refresh
            yield* statusWhen(
              (one) => one.state === "ok" && (one.readAt ?? 0) > (first.readAt ?? 0),
            )
          }),
        ),
      CASE_TIMEOUT,
    )

    it.live(
      "holds nothing, and says it read",
      () =>
        played(() =>
          Effect.gen(function* () {
            const first = yield* read
            yield* happen(spec.cues.empty)
            yield* refresh
            const empty = yield* statusWhen(
              (one) =>
                one.state === "ok" && (one.readAt ?? 0) > (first.readAt ?? 0) && one.rows === 0,
            )
            assert.isNull(empty.message, "an empty read is a read, not an error")
          }),
        ),
      CASE_TIMEOUT,
    )

    it.live(
      `reads ${MANY} items, past its first page`,
      () =>
        played(() =>
          Effect.gen(function* () {
            const first = yield* read
            const expected = Math.min(MANY, spec.cap ?? MANY)
            yield* happen(spec.cues.many, { count: MANY })
            yield* refresh
            const status = yield* statusWhen(
              (one) => one.state === "ok" && (one.readAt ?? 0) > (first.readAt ?? 0),
            )
            assert.strictEqual(
              status.rows,
              expected,
              `${status.rows} rows after the fake held ${MANY} items (expected ${expected}).`,
            )
          }),
        ),
      CASE_TIMEOUT,
    )

    it.live(
      "keeps its rows across a restart, and tells nothing again",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-conformance-" })
          // On a vault file: started again, the plugin still has the token its seed saved.
          const options = { home, vault: "file" as const }

          const before = yield* onSandbox(
            Effect.gen(function* () {
              const first = yield* read
              assert.isAbove(first.rows, 0)
              const told = yield* notifications
              assert.strictEqual(
                told.length,
                0,
                `${told.length} notifications were sent by the first read (expected 0).`,
              )
              const recorded = yield* events
              assert.strictEqual(
                recorded.length,
                0,
                `${recorded.length} events were recorded by the first read (expected 0).`,
              )
              // One change the plugin does not see before the restart: its service does not answer.
              yield* fault({ _tag: "Unreachable" })
              yield* happen(spec.cues.change, { text: "A colleague's words." })
              yield* statusWhen((one) => one.state === "failing")
              return first
            }),
            options,
          )

          yield* onSandbox(
            Effect.gen(function* () {
              // Its rows are there before it reads: the store kept them.
              const held = yield* statusWhen(() => true)
              assert.strictEqual(held.rows, before.rows, "the rows it held, at once")
              yield* refresh
              yield* statusWhen(
                (one) => one.state === "ok" && (one.readAt ?? 0) > (before.readAt ?? 0),
              )
              // The first read after the restart tells the change alone, nothing it knew. Had the
              // store lost its rows, that read would be a first one and would tell nothing.
              const told = yield* newNotifications(new Set())
              assert.strictEqual(
                told.length,
                1,
                `${told.length} notifications after the restart for one change (expected 1).`,
              )
              const recorded = yield* events
              assert.strictEqual(
                recorded.length,
                1,
                `${recorded.length} events after the restart for one change (expected 1): ${recorded.map((one) => one.name).join(", ")}.`,
              )
            }),
            options,
          )
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      CASE_TIMEOUT,
    )

    it.live(
      "tells a change once, when the next read sees it too",
      () =>
        played(() =>
          Effect.gen(function* () {
            yield* read
            const known = new Set((yield* notifications).map((one) => one.id))
            const recorded = new Set((yield* events).map((one) => one.id))
            yield* happen(spec.cues.change, { text: "A colleague's words." })
            const told = yield* newNotifications(known)
            assert.strictEqual(
              told.length,
              1,
              `${told.length} notices for one change (expected 1).`,
            )
            // Two reads one after the other: two at once are one read for the core.
            yield* refresh
            yield* refresh
            const after = (yield* notifications).filter((one) => !known.has(one.id))
            assert.deepStrictEqual(
              after.map(({ id, at }) => ({ id, at })),
              told.map(({ id, at }) => ({ id, at })),
              "the reads after it tell it again",
            )
            const added = (yield* events).filter((one) => !recorded.has(one.id))
            assert.strictEqual(
              added.length,
              1,
              `${added.length} events for one change (expected 1): ${added.map((one) => one.name).join(", ")}.`,
            )
          }),
        ),
      CASE_TIMEOUT,
    )

    it.live(
      "never puts outside text in an event or a notification",
      () =>
        played(() =>
          Effect.gen(function* () {
            yield* read
            const known = new Set((yield* notifications).map((one) => one.id))
            yield* happen(spec.cues.change, { text: OUTSIDE })
            yield* newNotifications(known)
            yield* refresh
            const told: ReadonlyArray<Notification> = yield* notifications
            const recorded: ReadonlyArray<DaiveEvent> = yield* events
            assert.isAbove(recorded.length, 0, "the change is recorded")
            for (const [what, all] of [
              ["an event", recorded],
              ["a notification", told],
            ] as const) {
              const text = JSON.stringify(all)
              for (const piece of [OUTSIDE, "onerror", "@all", "/close", "\u202e"]) {
                assert.notInclude(text, piece, `${what} says ${JSON.stringify(piece)}`)
              }
            }
          }),
        ),
      CASE_TIMEOUT,
    )
  })

  /** The notifications of the plugin that `known` does not have, once there is one. */
  const newNotifications = (known: ReadonlySet<string>) =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const all = yield* until(core.WatchNotifications(), (all) =>
        all.some((one) => one.source === plugin && !known.has(one.id)),
      )
      return all.filter((one) => one.source === plugin && !known.has(one.id))
    })
}
