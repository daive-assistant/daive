import {
  isEnded,
  isWorkAlive,
  keyedDiff,
  Refused,
  type WorkChange,
  WorkMessages,
  type WorkNode,
  type WorkRoot,
  workRefOf,
} from "@daive/sdk/contracts"
import {
  Clock,
  Context,
  Effect,
  Fiber,
  Layer,
  Queue,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Launcher, RunSteps, RunStore } from "../../runs/index.ts"
import { HeldSessions, SessionCommands, SessionTasks } from "../../sessions/index.ts"
import { underRoot, type WorkSources, type WorkTree, workOf } from "../domain/workTree.ts"

/** How often at most a stream of the tree sends: 4 times a second. */
const SEND_EVERY_MS = 250
/** How often a stream looks again by itself, so that what ended leaves its root in time. */
const LOOK_EVERY = "1 second"

const refused = (key: "unknownNode" | "cannotStop") =>
  new Refused({ message: WorkMessages.text(key) })

/** Two nodes that show the same. */
const sameNode = (a: WorkNode, b: WorkNode) => a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * The tree of the work under way, from the runs, their steps, the sessions held, their tasks and my commands:
 * computed once for every reader, and only while there is one; each stream takes its share of it
 * (`underRoot`), sent by key at most 4 times a second. Stop reads the state again before it acts.
 */
export class Work extends Context.Service<
  Work,
  {
    /** The nodes under `root`: a reset at once, then each change by key. */
    readonly watch: (root: WorkRoot) => Stream.Stream<WorkChange, Refused>
    /** Stops the node `id`, as the kind of work it is stops. */
    readonly stop: (id: string) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/work/Work") {
  static readonly layer = Layer.effect(
    Work,
    Effect.gen(function* () {
      const sessions = yield* HeldSessions
      const tasks = yield* SessionTasks
      const commands = yield* SessionCommands
      const runs = yield* RunStore
      const steps = yield* RunSteps
      const launcher = yield* Launcher
      const scope = yield* Effect.scope

      /** The tree as it is now, read again from each source. */
      const current = Effect.gen(function* () {
        const sources: WorkSources = {
          runs: (yield* SubscriptionRef.get(runs.runs)).values(),
          sessions: yield* sessions.list,
          tasks: yield* SubscriptionRef.get(tasks.all),
          commands: yield* SubscriptionRef.get(commands.all),
          steps: yield* SubscriptionRef.get(steps.heads),
        }
        return workOf(sources)
      })

      /** The tree every reader shares; `null` while nobody reads, or before its first count. */
      const shared = yield* SubscriptionRef.make<WorkTree | null>(null)
      const counting = yield* Semaphore.make(1)
      let readers = 0
      let computing: Fiber.Fiber<void> | null = null

      const compute = Stream.zipLatestAll(
        sessions.changes,
        SubscriptionRef.changes(runs.runs),
        SubscriptionRef.changes(tasks.all),
        SubscriptionRef.changes(commands.all),
        SubscriptionRef.changes(steps.heads),
      ).pipe(
        Stream.runForEach(([held, all, books, running, journals]) =>
          SubscriptionRef.set(
            shared,
            workOf({
              runs: all.values(),
              sessions: held,
              tasks: books,
              commands: running,
              steps: journals,
            }),
          ),
        ),
      )

      const join = counting.withPermit(
        Effect.gen(function* () {
          readers += 1
          if (computing === null) computing = yield* Effect.forkIn(compute, scope)
        }),
      )
      const leave = counting.withPermit(
        Effect.gen(function* () {
          readers -= 1
          if (readers > 0 || computing === null) return
          const fiber = computing
          computing = null
          yield* SubscriptionRef.set(shared, null)
          yield* Fiber.interrupt(fiber)
        }),
      )

      /** Refuses a root this Daive does not hold. */
      const known = (root: WorkRoot): Effect.Effect<void, Refused> => {
        switch (root._tag) {
          case "Session":
            return Effect.asVoid(sessions.get(root.id))
          case "Run":
            return Effect.asVoid(runs.get(root.id))
          default:
            return Effect.void
        }
      }

      return Work.of({
        watch: (root) =>
          Stream.unwrap(
            Effect.gen(function* () {
              yield* known(root)
              yield* Effect.acquireRelease(join, () => leave)
              // A change of the tree, or a second gone by, rings once.
              const bell = yield* Queue.sliding<void>(1)
              yield* Effect.forkScoped(
                Stream.merge(SubscriptionRef.changes(shared), Stream.tick(LOOK_EVERY)).pipe(
                  Stream.runForEach(() => Queue.offer(bell, undefined)),
                ),
              )
              let sent: ReadonlyMap<string, WorkNode> | null = null
              let sentAt = Number.NEGATIVE_INFINITY
              const next = Effect.gen(function* () {
                yield* Queue.take(bell)
                const before = yield* Clock.currentTimeMillis
                if (before - sentAt < SEND_EVERY_MS) {
                  yield* Effect.sleep(SEND_EVERY_MS - (before - sentAt))
                }
                const tree = yield* SubscriptionRef.get(shared)
                if (tree === null) return null
                const now = yield* Clock.currentTimeMillis
                const shown = underRoot(tree, root, now)
                let change: WorkChange | null
                if (sent === null) {
                  change = { reset: true, put: [...shown.values()], gone: [] }
                } else {
                  change = keyedDiff(sent, shown, sameNode)
                }
                if (change === null) return null
                sent = shown
                sentAt = now
                return change
              })
              return Stream.fromEffectRepeat(next).pipe(
                Stream.filter((change): change is WorkChange => change !== null),
              )
            }),
          ),

        stop: Effect.fn("work.Work.stop")(function* (id: string) {
          const ref = workRefOf(id)
          if (ref === null || ref._tag === "Step") return yield* refused("unknownNode")
          if (ref._tag === "Run") {
            // A run whose session took its place in the tree is stopped as a run all the same.
            const run = (yield* SubscriptionRef.get(runs.runs)).get(ref.id)
            if (run === undefined) return yield* refused("unknownNode")
            if (isEnded(run.status)) return yield* refused("cannotStop")
            return yield* launcher.stop(ref.id)
          }
          const node = (yield* current).nodes.get(id)
          if (node === undefined) return yield* refused("unknownNode")
          if (!isWorkAlive(node.state) || !node.can.includes("stop")) {
            return yield* refused("cannotStop")
          }
          switch (ref._tag) {
            case "Session":
              return yield* sessions.interrupt(ref.id)
            case "Task":
              return yield* tasks.stop(ref.session, ref.task)
            case "Command": {
              const running = (yield* SubscriptionRef.get(commands.all)).get(ref.session)
              if (running === undefined) return yield* refused("cannotStop")
              return yield* commands.stop(ref.session, running.run)
            }
          }
        }),
      })
    }),
  )
}
