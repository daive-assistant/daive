import {
  ANY_KIND,
  isEnded,
  type LabelledRef,
  literal,
  type OperationInfo,
  type Run,
  type SecretUse,
  type Subject,
  sampleValueOf,
  type TargetRef,
  type Trust,
  type Value,
} from "@daive/sdk/contracts"
import {
  Catalog,
  type JsonFile,
  Notifications,
  PluginFiles,
  Redactor,
  type RunScope,
  Runs,
  type StoreRefused,
} from "@daive/sdk/server"
import { Context, Duration, Effect, Layer, Option, Ref, type Schema, Stream } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { ScriptsPlugin } from "../../shared/plugin.ts"
import { SCRIPT_KIND, SCRIPT_LIMITS } from "../../shared/script.ts"
import {
  AskArgs,
  actionInfoOf,
  CALLS,
  englishReader,
  FunctionArgs,
  isScript,
  kindInfoOf,
  LaunchArgs,
  NotifyArgs,
  needsEnglish,
  noticeOf,
  RecordEventArgs,
  ROWS_TOO_LARGE,
  RunArgs,
  RunWaitArgs,
  readArgs,
  readsOthers,
  refOfKey,
  rowsFit,
  runInfoOf,
  SecretFetchArgs,
  STATE_FULL,
  STATE_SPEC,
  type StateFile,
  StateKeyArgs,
  StateSetArgs,
  StoreGetArgs,
  StoreQueryArgs,
  StoreRefreshArgs,
  stateFileOf,
  stateFits,
  stateKeyProblem,
  storeInfoOf,
  TargetArgs,
  TargetsArgs,
  targetOf,
  targetsOfQuery,
  targetsQueryProblem,
  waitSecondsOf,
  withStateKey,
} from "../domain/calls.ts"
import { mapStrings, stringsIn } from "../domain/harness.ts"
import type { ToolAsk } from "../ports/ToolServer.ts"
import { Asks } from "./Asks.ts"
import { ancestorsOf } from "./ancestors.ts"
import type { ScriptCall } from "./ScriptRunner.ts"

/**
 * Whose state a run keeps: `own`, the script's own file; `copy`, a copy of it held in memory for
 * this run alone, which it reads and changes without touching the script's (a test); `empty`, one
 * that starts with nothing and is forgotten at its end (the code of a step, which has no file).
 */
export type StateKept = "own" | "copy" | "empty"

/** What `ScriptCalls.open` answers the calls of. */
export interface CallsOf {
  /** The script's name: what its notices and its guards name. */
  readonly script: string
  /** The functions whose write leaves without asking me, as the run was admitted. */
  readonly writes: ReadonlyArray<string>
  readonly state: StateKept
  /** What its folder, as judged, asks of my vault; `null`: it declares no secret. */
  readonly secrets: SecretUse | null
  /** It is a trial (a test): each of its writes with a secret asks me, whatever I approved. */
  readonly trial?: boolean
  /** The made-up target it is tried on: what is asked of it is made up too, and never leaves. */
  readonly example?: LabelledRef | null
  /** What its notices and its questions to Claude call it; `script` without one. */
  readonly title?: string
  /** What the runs it launches are steps of, `<step>#<n>`: `script` without one. */
  readonly step?: string
}

/** A state held in memory, as a file of it reads and writes. */
const heldState = (start: StateFile) =>
  Effect.map(
    Ref.make(start),
    (ref): Pick<JsonFile<StateFile>, "read" | "update"> => ({
      read: Ref.get(ref),
      update: (f) => Ref.updateAndGet(ref, f),
    }),
  )

/** One run of a script, as its calls are answered. */
interface Calling {
  readonly scope: RunScope
  /** The script's name. */
  readonly script: string
  /** The functions whose write leaves without asking me: those its folder declared when admitted. */
  readonly writes: ReadonlySet<string>
  readonly secrets: SecretUse | null
  readonly trial: boolean
  readonly example: LabelledRef | null
  /** What its notices and its questions to Claude call it. */
  readonly title: string
  /** What the runs it launches are steps of: `<step>#<n>`. */
  readonly step: string
  /** How many runs it launched so far. */
  readonly steps: Ref.Ref<number>
  /** Its calls Daive holds now. */
  readonly held: Ref.Ref<Held>
  /** Its state, as it reads and changes it. */
  readonly state: Effect.Effect<Pick<JsonFile<StateFile>, "read" | "update">, string>
}

/** The calls of a script Daive holds now: all of them, and the questions to Claude among them. */
interface Held {
  readonly calls: number
  readonly asks: number
}

const fail = (message: string) => Effect.fail(message)

const NO_SECRETS =
  'Only a script that declares secrets makes such a request: "secrets": ["ACME_TOKEN"] in script.json. The code of a workflow\'s step cannot: call a script.'

/** Whether a call of `info` on `target` (`null`: the run's own) is on the made-up target of a test. */
const isOnExample = (
  example: LabelledRef | null,
  info: Pick<OperationInfo, "kind" | "targetless">,
  target: string | null,
): boolean =>
  example !== null &&
  info.targetless !== true &&
  (info.kind === example.kind || info.kind === ANY_KIND) &&
  (target === null || target === example.label)

/** What a call past the most a script holds at once is answered. */
const CALLS_AT_ONCE = `A script makes ${SCRIPT_LIMITS.callsAtOnce} calls to Daive at once at most: await one before making another.`
const ASKS_AT_ONCE = `A script asks Claude ${SCRIPT_LIMITS.asksAtOnce} questions at once at most: await one before asking another.`

/**
 * What answers the calls a script makes to Daive (`daive:core`, the generated modules), for one
 * run: each call is closed over the run's `RunScope`, so that everything it does is the run's, under
 * the core's guards. Nothing here decides what a script may do toward the outside:
 *
 * - a plugin's function goes to `RunScope.call`, here and nowhere else (`test/doors.test.ts`): the
 *   core asks me before every write, on the function's own preview, whoever is behind the run, but
 *   for the writes the kind hands over with the run (`writes`): those the folder declared when I
 *   approved it. Nothing the script says, nor its `script.json` since, adds one. On the made-up
 *   target of a test it goes nowhere: `exampleCall`;
 * - a request that names a secret goes to `RunScope.fetch`, as what the folder judged at the start
 *   declares: the vault has the values and says what leaves by itself, the core asks me the rest;
 * - a launch goes to `RunScope.children.launch`: a step of this run, its grant narrowed, marked as it is;
 * - a question to Claude goes to `Asks`, which opens its session through `RunScope.openSession`;
 * - the plugins' stores are read through `RunScope.stores`, which marks the run itself;
 *   `SCRIPT_LIMITS.rowsBytes` of rows at most in one answer.
 *
 * What it adds is what a script reads: a call that gave it text others wrote (a target's field, a
 * function's output, a run that read some, a state key such a run set) marks the run
 * (`RunScope.markOutside`), a colleague's text as a stranger's, since the script's code keeps no
 * trust on what it holds: the sessions and the children it opens next start marked. What it keeps
 * (its state) and what it passes on (a child's inputs, a function's inputs, a question to Claude)
 * are scrubbed of the vault's values, as every answer is. A script holds `SCRIPT_LIMITS.callsAtOnce` calls at once at most, its
 * questions to Claude `SCRIPT_LIMITS.asksAtOnce`; it never launches a script that runs above it,
 * nor waits for its own run or one above it. No call writes the approvals. Its errors are English:
 * a script reads them as the message of what its `await` throws.
 */
export class ScriptCalls extends Context.Service<
  ScriptCalls,
  {
    /** How the calls of the run of `scope`, a run of `of.script`, are answered. */
    readonly open: (scope: RunScope, of: CallsOf) => Effect.Effect<ScriptCall>
  }
>()("@daive/plugin-scripts/ScriptCalls") {
  static readonly layer = Layer.effect(
    ScriptCalls,
    Effect.gen(function* () {
      const notifications = yield* Notifications
      const catalog = yield* Catalog
      const runs = yield* Runs
      const files = yield* PluginFiles
      const redactor = yield* Redactor
      const asks = yield* Asks
      const english = englishReader()

      const snapshotNow = Effect.flatMap(Stream.runHead(catalog.changes), (found) =>
        Option.isNone(found)
          ? fail("Daive's catalog is not ready yet: try again.")
          : Effect.succeed(found.value),
      )

      /**
       * `value` with every string of it, keys included, scrubbed of the vault's values: what a
       * script reads, what it keeps (its state) and what it passes on (a child's inputs, a
       * function's inputs, a question to Claude) never carries one.
       */
      const scrubbed = <A>(value: A) =>
        Effect.gen(function* () {
          const strings = stringsIn(value)
          const clean = yield* Effect.forEach(strings, (text) => redactor.scrub(text))
          const map = new Map(strings.map((text, index) => [text, clean[index] ?? text]))
          return mapStrings(value, (text) => map.get(text) ?? text) as A
        })

      /** The runs this run is a step of, the nearest first. */
      const ancestors = (calling: Calling) =>
        Effect.map(ancestorsOf(runs, calling.scope.run), (chain) => chain.runs)

      /** The run as it stands now: what it read since it started counts. */
      const current = (calling: Calling) =>
        runs.get(calling.scope.run.id).pipe(Effect.orElseSucceed(() => calling.scope.run))

      /**
       * The target `text` names: one of the run's own by its label, what a kind reads it as (one of
       * `kind` first, when the caller wants one), a `<kind>:<id>` key, or a target Daive lists
       * under that label.
       */
      const refOf = (run: Run, text: string, kind?: string) =>
        Effect.gen(function* () {
          const wanted = (one: { readonly kind: string }) => kind === undefined || one.kind === kind
          const own = Object.values(run.targets)
            .flat()
            .find((one) => one.label === text && wanted(one))
          if (own !== undefined) return { kind: own.kind, id: own.id } satisfies TargetRef
          const parsed = yield* catalog.parse(text)
          const read = parsed.find((one) => wanted(one.ref)) ?? parsed[0]
          if (read !== undefined) return read.ref
          const kinds = (yield* snapshotNow).targetKinds.map((one) => one.kind)
          const key = refOfKey(text, kinds)
          if (key !== null) return key
          for (const one of kinds.filter((name) => kind === undefined || name === kind)) {
            const listed = (yield* catalog.targets(one)).find((target) => target.label === text)
            if (listed !== undefined) return listed.ref
          }
          return yield* fail(`${text} names no target Daive knows.`)
        })

      // --- notify -------------------------------------------------------------------------------

      const notify = (calling: Calling, args: NotifyArgs) =>
        Effect.gen(function* () {
          const notice = noticeOf(args, calling.scope.run.id)
          if (notice._tag === "Wrong") return yield* fail(notice.error)
          yield* notifications
            .notify(ScriptsPlugin.notices.message, {
              title: ScriptMessages.text("notice.title", {
                script: calling.title,
                title: notice.title,
              }),
              ...(notice.body === null ? {} : { body: literal(notice.body) }),
              ...(notice.level === undefined ? {} : { level: notice.level }),
              href: notice.href,
            })
            .pipe(Effect.mapError(() => "Daive could not send the notification."))
          return null
        })

      // --- actions, scripts, runs ---------------------------------------------------------------

      const actions = Effect.map(snapshotNow, (snapshot) =>
        snapshot.launchables.map((one) => actionInfoOf(one, english)),
      )

      const launch = (calling: Calling, args: LaunchArgs) =>
        Effect.gen(function* () {
          const subject: Subject | null =
            args.script !== undefined
              ? { kind: SCRIPT_KIND, name: args.script }
              : args.action !== undefined
                ? { kind: args.action.kind, name: args.action.name }
                : null
          if (subject === null) return yield* fail("Say what to launch: a script or an action.")
          if (isScript(subject, calling.script)) {
            return yield* fail(`The script ${calling.script} cannot run itself.`)
          }
          // Nor through another script: a run of it above this one.
          const above = yield* ancestors(calling)
          if (
            subject.kind === SCRIPT_KIND &&
            above.some((one) => isScript(one.subject, subject.name))
          ) {
            return yield* fail(
              `The script ${subject.name} runs above this one: a script cannot run itself through another.`,
            )
          }
          const run = yield* current(calling)
          const targets: Array<TargetRef> = []
          for (const text of args.targets) targets.push(yield* refOf(run, text))
          // What a run that read outside text gives is outside text.
          const trust: Trust = run.readOutside ? "outside" : "own"
          // What a script passes on is scrubbed as what it keeps: a child's run keeps its inputs.
          const inputs = yield* scrubbed(args.inputs as Readonly<Record<string, Value>>)
          const step = `${calling.step}#${yield* Ref.updateAndGet(calling.steps, (count) => count + 1)}`
          const child = yield* calling.scope.children
            .launch({
              subject,
              targets,
              inputs: Object.fromEntries(
                Object.entries(inputs).map(([name, value]) => [name, { value, trust }]),
              ),
              // An action where its own placement says (an agent's worktree, a target's branch);
              // another script in this run's folder, as a step of it.
              place: args.script !== undefined ? "parent" : "own",
              step,
            })
            .pipe(
              Effect.mapError((refused) => needsEnglish(refused.needs, refused.message, english)),
            )
          return runInfoOf(child, english)
        })

      /** A run, as a script reads it: one that read outside text marks the run that reads it. */
      const readRun = (calling: Calling, id: string) =>
        Effect.gen(function* () {
          const run = yield* runs.get(id).pipe(Effect.mapError(() => `Daive keeps no run ${id}.`))
          if (run.readOutside && id !== calling.scope.run.id) yield* calling.scope.markOutside
          return runInfoOf(run, english)
        })

      /**
       * Held until the run `id` ended, `timeout` seconds at most: one call, never a poll. Never on
       * the script's own run, nor on a run it is a step of: neither ends before it does.
       */
      const waitRun = (calling: Calling, id: string, timeout: number) =>
        Effect.gen(function* () {
          if (id === calling.scope.run.id) {
            return yield* fail(
              "A script cannot wait for its own run: it ends when the script does.",
            )
          }
          if ((yield* ancestors(calling)).some((one) => one.id === id)) {
            return yield* fail(
              `A script cannot wait for the run ${id}: it is a step of it, so that run ends after it.`,
            )
          }
          const gone = () => `Daive keeps no run ${id}.`
          const first = yield* runs.get(id).pipe(Effect.mapError(gone))
          if (!isEnded(first.status)) {
            const seconds = waitSecondsOf(timeout)
            const followed: Stream.Stream<Run, string> =
              first.parent === calling.scope.run.id
                ? calling.scope.children.follow(id)
                : runs.changes.pipe(
                    Stream.mapEffect(() => runs.get(id).pipe(Effect.mapError(gone))),
                  )
            yield* followed.pipe(
              Stream.filter((run) => isEnded(run.status)),
              Stream.runHead,
              Effect.timeoutOption(Duration.seconds(seconds)),
            )
            // Read again rather than trusted: the time ran out, or what was followed stopped.
            const last = yield* runs.get(id).pipe(Effect.mapError(gone))
            if (!isEnded(last.status)) {
              return yield* fail(`The run ${id} did not end in ${seconds} s: it goes on.`)
            }
          }
          return yield* readRun(calling, id)
        })

      // --- targets ------------------------------------------------------------------------------

      const kinds = Effect.map(snapshotNow, (snapshot) =>
        snapshot.targetKinds.map((kind) => kindInfoOf(kind, english)),
      )

      const listTargets = (calling: Calling, args: TargetsArgs) =>
        Effect.gen(function* () {
          const snapshot = yield* snapshotNow
          const problem = targetsQueryProblem(snapshot, args)
          if (problem !== null) return yield* fail(problem)
          const found = targetsOfQuery(yield* catalog.targets(args.kind), args)
          const kind = snapshot.targetKinds.find((one) => one.kind === args.kind)
          if (readsOthers(kind, found)) yield* calling.scope.markOutside
          return found.map(targetOf)
        })

      /** The target a reference names: as Daive lists it, else read again by its kind; or `null`. */
      const findTarget = (calling: Calling, args: TargetArgs) =>
        Effect.gen(function* () {
          const ref: TargetRef | null =
            args.kind !== undefined && args.id !== undefined
              ? { kind: args.kind, id: args.id }
              : yield* refOf(yield* current(calling), args.reference).pipe(
                  Effect.orElseSucceed(() => null),
                )
          if (ref === null) return null
          const kind = (yield* snapshotNow).targetKinds.find((one) => one.kind === ref.kind)
          if (kind === undefined) return null
          const listed = (yield* catalog.targets(ref.kind)).find(
            (target) => target.ref.id === ref.id,
          )
          const found =
            listed ?? (yield* catalog.resolve(ref).pipe(Effect.orElseSucceed(() => null)))
          if (found === null) return null
          if (readsOthers(kind, [found])) yield* calling.scope.markOutside
          return targetOf(found)
        })

      // --- the plugins' functions ---------------------------------------------------------------

      /**
       * A function called on the made-up target of a test: its plugin is never asked, since the
       * target exists nowhere. A read gives values made up from its outputs' types; a write is
       * refused, before any card: there is nothing to write to.
       */
      const exampleCall = (scope: RunScope, info: OperationInfo) =>
        info.effect === "write"
          ? fail(
              `${info.id} was asked to write on the made-up target of this test: nothing was written. Test it on a real target to see its card.`,
            )
          : Effect.as(
              scope.log(`${info.id}: made-up values, since the target of this test is made up.`),
              Object.fromEntries(
                info.outputs.map((output) => [
                  output.name,
                  sampleValueOf(output.type, output.name),
                ]),
              ),
            )

      const callFunction = (calling: Calling, args: FunctionArgs) =>
        Effect.gen(function* () {
          const info = (yield* snapshotNow).functions.find((one) => one.id === args.id)
          if (info !== undefined && isOnExample(calling.example, info, args.target)) {
            return yield* exampleCall(calling.scope, info)
          }
          const target =
            args.target === null || info?.targetless === true
              ? undefined
              : yield* refOf(yield* current(calling), args.target, info?.kind)
          // The one door: the core checks it, asks me before a write, marks what it read.
          const called = yield* calling.scope
            .call({
              function: args.id,
              ...(target === undefined ? {} : { target }),
              // Its preview and the run's waits show them: scrubbed as what a script keeps.
              inputs: yield* scrubbed(args.input as Readonly<Record<string, Value>>),
              ...(calling.writes.has(args.id) ? { approved: true } : {}),
            })
            .pipe(
              Effect.mapError((failure) =>
                failure._tag === "OperationCancelled"
                  ? `I said no to ${args.id}: nothing was written.`
                  : failure.reason,
              ),
            )
          // The core marked what came from outside; a colleague's text loses its trust here too.
          if (
            Object.values(called.outputs).some(
              (output) => output.trust !== "own" && output.value !== null,
            )
          ) {
            yield* calling.scope.markOutside
          }
          return Object.fromEntries(
            Object.entries(called.outputs).map(([name, output]) => [name, output.value]),
          )
        })

      // --- requests with a secret ---------------------------------------------------------------

      /** `secrets.fetch`: the vault makes it, the core judges it; the script never has a value. */
      const secretFetch = (calling: Calling, args: SecretFetchArgs) =>
        Effect.gen(function* () {
          if (calling.secrets === null) return yield* fail(NO_SECRETS)
          const answer = yield* calling.scope
            .fetch({
              use: calling.secrets,
              ...(calling.trial ? { everyWriteAsks: true } : {}),
              method: args.method,
              url: args.url,
              headers: args.headers,
              body: args.body === null ? null : Buffer.from(args.body, "base64"),
            })
            .pipe(
              Effect.mapError((failure) =>
                failure._tag === "OperationCancelled"
                  ? `I said no to ${args.method} ${args.url}: nothing was sent.`
                  : failure.reason,
              ),
            )
          return {
            status: answer.status,
            headers: answer.headers,
            body: Buffer.from(answer.body).toString("base64"),
          }
        })

      // --- the plugins' stores ------------------------------------------------------------------

      const stores = Effect.map(snapshotNow, (snapshot) =>
        snapshot.stores.map((one) => storeInfoOf(one, english)),
      )

      /** The answer of a read of a store: the core marked the run itself; its refusal in English. */
      const storeRead = <A>(read: Effect.Effect<A, StoreRefused>) =>
        Effect.gen(function* () {
          const found = yield* Effect.mapError(read, (refused) => refused.reason)
          return rowsFit(found) ? found : yield* fail(ROWS_TOO_LARGE)
        })

      // --- state --------------------------------------------------------------------------------

      /** The script's own state file: its state, or what a test's copy starts from. */
      const stateFile = (script: string) =>
        files
          .file(stateFileOf(script), STATE_SPEC)
          .pipe(Effect.mapError(() => "This script's state was written by a newer Daive."))

      const stateOf = (calling: Calling) => calling.state

      /** `key` as it is kept: checked, and scrubbed as every string a script keeps. */
      const keptKey = (key: string) => {
        const problem = stateKeyProblem(key)
        return problem === null ? redactor.scrub(key) : fail(problem)
      }

      const stateGet = (calling: Calling, asked: string) =>
        Effect.gen(function* () {
          const key = yield* keptKey(asked)
          const { values, outside } = yield* (yield* stateOf(calling)).read
          if (!Object.hasOwn(values, key)) return null
          if (outside?.includes(key) === true) yield* calling.scope.markOutside
          return { value: values[key] ?? null }
        })

      const stateSet = (calling: Calling, asked: string, value: Value) =>
        Effect.gen(function* () {
          const key = yield* keptKey(asked)
          const file = yield* stateOf(calling)
          const kept = yield* scrubbed(value)
          // What a run that read outside text keeps is outside text.
          const outside = (yield* current(calling)).readOutside
          let fits = true
          yield* file.update((held) => {
            const next = withStateKey(held, key, kept, outside)
            fits = stateFits(next.values)
            return fits ? next : held
          })
          if (!fits) return yield* fail(STATE_FULL)
          return null
        })

      const stateDelete = (calling: Calling, asked: string) =>
        Effect.gen(function* () {
          const key = yield* keptKey(asked)
          const file = yield* stateOf(calling)
          yield* file.update((held) => withStateKey(held, key, undefined, false))
          return null
        })

      const stateAll = (calling: Calling) =>
        Effect.gen(function* () {
          const { values, outside } = yield* (yield* stateOf(calling)).read
          if ((outside ?? []).length > 0) yield* calling.scope.markOutside
          return values
        })

      // --- The calls, by name -------------------------------------------------------------------

      /** The call `ask`, its arguments read as `schema`, answered by `answer`. */
      const reading = <S extends Schema.Top & { readonly DecodingServices: never }, A>(
        schema: S,
        ask: ToolAsk,
        answer: (args: S["Type"]) => Effect.Effect<A, string>,
      ): Effect.Effect<A, string> => {
        const read = readArgs(schema, ask.tool, ask.args)
        return read._tag === "Wrong" ? fail(read.error) : answer(read.args)
      }

      const answer = (calling: Calling, ask: ToolAsk): Effect.Effect<unknown, string> => {
        switch (ask.tool) {
          case CALLS.notify:
            return reading(NotifyArgs, ask, (args) => notify(calling, args))
          case CALLS.recordEvent:
            return reading(RecordEventArgs, ask, ({ name, inputs }) =>
              Effect.gen(function* () {
                // My history shows what it holds: scrubbed as what a script keeps.
                const kept = yield* scrubbed(inputs as Readonly<Record<string, Value>>)
                // A test starts on example data: my automations would start on what never happened.
                const only = calling.trial ? { checkOnly: true as const } : {}
                return yield* calling.scope.record({ name, inputs: kept, ...only }).pipe(
                  Effect.as(null),
                  Effect.mapError((refused) => english.englishOf(refused.message)),
                )
              }),
            )
          case CALLS.actions:
            return actions
          case CALLS.launch:
            return reading(LaunchArgs, ask, (args) => launch(calling, args))
          case CALLS.run:
            return reading(RunArgs, ask, (args) => readRun(calling, args.id))
          case CALLS.runWait:
            return reading(RunWaitArgs, ask, (args) => waitRun(calling, args.id, args.timeout))
          case CALLS.kinds:
            return kinds
          case CALLS.targets:
            return reading(TargetsArgs, ask, (args) => listTargets(calling, args))
          case CALLS.target:
            return reading(TargetArgs, ask, (args) => findTarget(calling, args))
          case CALLS.stateGet:
            return reading(StateKeyArgs, ask, (args) => stateGet(calling, args.key))
          case CALLS.stateSet:
            return reading(StateSetArgs, ask, (args) => stateSet(calling, args.key, args.value))
          case CALLS.stateDelete:
            return reading(StateKeyArgs, ask, (args) => stateDelete(calling, args.key))
          case CALLS.stateAll:
            return stateAll(calling)
          case CALLS.ask:
            return reading(AskArgs, ask, (args) =>
              Effect.gen(function* () {
                // The question becomes a session's conversation: scrubbed as what a script keeps.
                const prompt = yield* redactor.scrub(args.prompt)
                const schema =
                  args.schema === undefined ? undefined : yield* scrubbed(args.schema as Value)
                return yield* asks.ask(calling.scope, calling.title, {
                  ...args,
                  prompt,
                  ...(schema === undefined ? {} : { schema }),
                })
              }),
            )
          case CALLS.stores:
            return stores
          case CALLS.storeGet:
            return reading(StoreGetArgs, ask, ({ kind, id }) =>
              storeRead(Effect.map(calling.scope.stores.get(kind, id), Option.getOrNull)),
            )
          case CALLS.storeRows:
            return reading(StoreQueryArgs, ask, (query) =>
              storeRead(calling.scope.stores.rows(query)),
            )
          case CALLS.storeCount:
            return reading(StoreQueryArgs, ask, (query) =>
              storeRead(calling.scope.stores.count(query)),
            )
          case CALLS.storeRefresh:
            return reading(StoreRefreshArgs, ask, ({ source }) =>
              storeRead(Effect.as(calling.scope.stores.refresh(source), null)),
            )
          case CALLS.secretFetch:
            return reading(SecretFetchArgs, ask, (args) => secretFetch(calling, args))
          case CALLS.function:
            return reading(FunctionArgs, ask, (args) => callFunction(calling, args))
          default:
            return fail(`Daive has no call ${ask.tool}.`)
        }
      }

      const open = Effect.fn("scripts.ScriptCalls.open")(function* (scope: RunScope, of: CallsOf) {
        const calling: Calling = {
          scope,
          script: of.script,
          title: of.title ?? of.script,
          step: of.step ?? "script",
          writes: new Set(of.writes),
          secrets: of.secrets,
          trial: of.trial === true,
          example: of.example ?? null,
          steps: yield* Ref.make(0),
          held: yield* Ref.make<Held>({ calls: 0, asks: 0 }),
          // A copy is read once, at its first use, as the script's state is then.
          state:
            of.state === "own"
              ? stateFile(of.script)
              : yield* Effect.cached(
                  of.state === "empty"
                    ? heldState(STATE_SPEC.empty)
                    : Effect.flatMap(
                        Effect.flatMap(stateFile(of.script), (file) => file.read),
                        heldState,
                      ),
                ),
        }
        const isAsk = (ask: ToolAsk) => ask.tool === CALLS.ask
        // A call past the most a script holds at once is refused at once, not queued.
        const admit = (ask: ToolAsk) =>
          Ref.modify(calling.held, (held): readonly [string | null, Held] => {
            if (held.calls >= SCRIPT_LIMITS.callsAtOnce) return [CALLS_AT_ONCE, held]
            if (isAsk(ask) && held.asks >= SCRIPT_LIMITS.asksAtOnce) return [ASKS_AT_ONCE, held]
            return [null, { calls: held.calls + 1, asks: held.asks + (isAsk(ask) ? 1 : 0) }]
          })
        const release = (ask: ToolAsk) =>
          Ref.update(calling.held, (held) => ({
            calls: held.calls - 1,
            asks: held.asks - (isAsk(ask) ? 1 : 0),
          }))
        const call: ScriptCall = (ask) =>
          Effect.acquireUseRelease(
            admit(ask),
            (refused) =>
              refused === null ? Effect.flatMap(answer(calling, ask), scrubbed) : fail(refused),
            (refused) => (refused === null ? release(ask) : Effect.void),
          ).pipe(
            // The call's span: its name, never its arguments nor its answer.
            Effect.withSpan("scripts.ScriptCalls.call", { attributes: { "call.tool": ask.tool } }),
          )
        return call
      })

      return ScriptCalls.of({ open })
    }),
  )
}
