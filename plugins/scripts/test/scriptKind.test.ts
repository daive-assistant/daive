import {
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  literal,
  type OperationInfo,
  OUTPUT_LIMITS,
  type OutputSpec,
  type ProjectVariable,
  Refused,
  type ResolvedInput,
  type Run,
  type SessionSummary,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  Catalog,
  PluginFiles,
  type RunFailed,
  type RunInterrupted,
  type RunScope,
  Runs,
  Workspaces,
} from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Layer, Option, Path, Stream } from "effect"
import { ScriptMessages } from "../src/messages.ts"
import { Approvals } from "../src/server/application/Approvals.ts"
import { EditorFiles } from "../src/server/application/EditorFiles.ts"
import { returnedLine } from "../src/server/application/execution.ts"
import { digestOfFingerprints } from "../src/server/application/folderFiles.ts"
import { ScriptCalls } from "../src/server/application/ScriptCalls.ts"
import {
  type ScriptExecution,
  ScriptFailed,
  type ScriptResult,
  ScriptRunner,
} from "../src/server/application/ScriptRunner.ts"
import { Scripts } from "../src/server/application/Scripts.ts"
import { type ScriptTest, ScriptTests, testDefOf } from "../src/server/application/ScriptTests.ts"
import { makeScriptKind } from "../src/server/application/scriptKind.ts"
import {
  APPROVALS_FILE,
  type ApprovalsFile,
  START_OPERATION,
} from "../src/server/domain/approvals.ts"
import { scriptEditorRoute } from "../src/server/domain/routes.ts"
import type { FileFingerprint } from "../src/shared/folderDigest.ts"
import { SCRIPT_LIMITS, type ScriptFile, type ScriptInfo } from "../src/shared/script.ts"
import {
  authorOf,
  fakeCatalog,
  fakeRuns,
  fakeSessions,
  keyOf,
  memoryFiles,
  recordingScope,
  runOf,
  type ScopeAnswers,
  snapshotOf,
} from "./fixtures/fakes.ts"

const FILE: ScriptFile = {
  version: 1,
  description: "Says the branch is ready.",
  inputs: [{ name: "branch", type: "branch", label: literal("Branch") }],
  outputs: [
    { name: "count", type: "number", label: literal("Count"), description: "How many." },
    {
      name: "note",
      type: { target: "probe.note" },
      label: literal("Note"),
      description: "The note it wrote on.",
      required: false,
    },
  ],
  bindings: [],
  effects: "local",
  timeout: 30,
}

const SAVED: ReadonlyArray<FileFingerprint> = [
  { path: "script.json", hash: "j1" },
  { path: "script.ts", hash: "t1" },
]
const PULLED: ReadonlyArray<FileFingerprint> = [
  { path: "script.json", hash: "j1" },
  { path: "script.ts", hash: "t2" },
]
const PULLED_AGAIN: ReadonlyArray<FileFingerprint> = [
  { path: "script.json", hash: "j1" },
  { path: "script.ts", hash: "t3" },
]

/** The scripts' folders as these tests move them: what each script's folder holds now. */
interface Disk {
  folders: Record<string, ReadonlyArray<FileFingerprint>>
  issues: ScriptInfo["issues"]
  /** The writes their `script.json` declares. */
  writes: ReadonlyArray<string>
  /** The variables of the project now, which every script imports. */
  variables: ReadonlyArray<ProjectVariable>
}

/** A function of a plugin that writes, and one that reads. */
const functionOf = (id: string, label: string, effect: "read" | "write"): OperationInfo => ({
  id,
  plugin: "probe",
  kind: "probe.note",
  label: literal(label),
  description: label,
  inputs: [],
  outputs: [],
  effect,
  confirm: effect === "write",
  trust: "own",
})
const FUNCTIONS = [
  functionOf("probe.read_note", "Read a note", "read"),
  functionOf("probe.post_note", "Post on a note", "write"),
  functionOf("probe.close_note", "Close a note", "write"),
]

const infoOf = (name: string, disk: Disk): ScriptInfo => ({
  name,
  file: disk.writes.length === 0 ? FILE : { ...FILE, writes: disk.writes },
  digest: digestOfFingerprints(disk.folders[name] ?? []),
  issues: disk.issues,
  ...(disk.variables.length === 0 ? {} : { variables: disk.variables.map((one) => one.name) }),
})

const fakeScripts = (disk: Disk) => {
  const known = <A>(name: string, give: () => A) =>
    Effect.suspend(() =>
      disk.folders[name] === undefined
        ? Effect.fail(new Refused({ message: ScriptMessages.text("refused.unknown", { name }) }))
        : Effect.succeed(give()),
    )
  const notUsed = Effect.die("not used by the kind")
  return Scripts.of({
    schemas: { now: Effect.succeed([]), changes: Stream.succeed([]) },
    folder: "/project/scripts",
    changes: Stream.make(Object.keys(disk.folders).map((name) => infoOf(name, disk))),
    list: Effect.succeed([]),
    get: (name) => known(name, () => infoOf(name, disk)),
    folderOf: (name) => known(name, () => `/project/scripts/${name}`),
    reading: (name) =>
      known(name, () => ({
        script: infoOf(name, disk),
        fingerprints: disk.folders[name] ?? [],
      })),
    source: () => notUsed,
    check: () => Effect.succeed([]),
    save: () => notUsed,
    remove: () => notUsed,
    refresh: Effect.void,
  })
}

interface World {
  readonly disk?: Partial<Disk>
  /** What the approvals file holds before. */
  readonly approved?: Readonly<Record<string, ReadonlyArray<FileFingerprint>>>
  /** The runs Daive keeps: the parents of the run under test. */
  readonly runs?: ReadonlyArray<Run>
  readonly result?: Effect.Effect<ScriptResult, ScriptFailed>
  /** The tests made of what an editor showed, by name. */
  readonly tests?: Readonly<Record<string, ScriptTest>>
  /** The sessions Daive holds: the Author's conversations on a script among them. */
  readonly sessions?: ReadonlyArray<SessionSummary>
}

/** The kind over fakes: the process is a counter, the approvals a file in memory. */
const withKind = <A, E>(
  world: World,
  body: (ctx: {
    readonly kind: ActionKind
    readonly disk: Disk
    /** Every execution the runner was asked for: one per process that would start. */
    readonly executions: Array<ScriptExecution>
    /** The writes each of them may make without asking me, in the same order. */
    readonly granted: Array<ReadonlyArray<string>>
    /** Whose state each of them keeps, and as which script, in the same order. */
    readonly kept: Array<string>
    readonly files: ReturnType<typeof memoryFiles>
    readonly approvedDigest: (name: string) => string | undefined
  }) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const disk: Disk = {
      folders: { ready: SAVED },
      issues: [],
      writes: [],
      variables: [],
      ...world.disk,
    }
    const executions: Array<ScriptExecution> = []
    const granted: Array<ReadonlyArray<string>> = []
    const kept: Array<string> = []
    const files = memoryFiles(
      world.approved === undefined
        ? {}
        : {
            [APPROVALS_FILE]: {
              version: 1,
              scripts: Object.fromEntries(
                Object.entries(world.approved).map(([name, fingerprints]) => [
                  name,
                  { digest: digestOfFingerprints(fingerprints), files: [...fingerprints], at: 1 },
                ]),
              ),
            } satisfies ApprovalsFile,
          },
    )
    const note = snapshotOf({ kind: "probe.note", id: "1", label: "note#1" })
    const layer = Layer.mergeAll(
      Layer.succeed(Scripts, fakeScripts(disk)),
      Layer.succeed(
        EditorFiles,
        EditorFiles.of({
          modules: Effect.succeed({ actions: "/types/actions.mjs" }),
          scriptModules: Effect.succeed([]),
          types: () => Effect.die("not used"),
          sync: Effect.void,
        }),
      ),
      Layer.succeed(
        ScriptRunner,
        ScriptRunner.of({
          execute: (execution) => {
            executions.push(execution)
            return world.result ?? Effect.succeed({ outputs: { count: 2 }, unparsed: {} })
          },
        }),
      ),
      Layer.succeed(
        ScriptCalls,
        ScriptCalls.of({
          open: (_scope, { script, writes, state }) =>
            Effect.sync(() => {
              granted.push(writes)
              kept.push(`${state} of ${script}`)
              return () => Effect.succeed(null)
            }),
        }),
      ),
      Layer.succeed(
        Catalog,
        Catalog.of({
          ...fakeCatalog({}, [note]),
          changes: Stream.unwrap(
            Effect.sync(
              () =>
                fakeCatalog({ functions: FUNCTIONS, variables: disk.variables }, [note]).changes,
            ),
          ),
        }),
      ),
      Layer.succeed(Runs, fakeRuns(world.runs ?? [])),
      Layer.succeed(
        Workspaces,
        Workspaces.of({
          list: Effect.succeed([]),
          changes: Stream.empty,
          get: (id) =>
            id === "api"
              ? Effect.succeed({
                  id,
                  name: "api",
                  path: "/home/me/api",
                  kind: "git" as const,
                  remote: null,
                  defaultBranch: "main",
                  available: true,
                  worktrees: DEFAULT_WORKTREE_POLICY,
                  recipe: DEFAULT_WORKTREE_RECIPE,
                  radar: DEFAULT_RADAR_POLICY,
                  addedAt: 0,
                })
              : Effect.fail(new Refused({ message: literal("No such workspace.") })),
          git: () => Effect.die("not used"),
        }),
      ),
      Approvals.layer.pipe(
        Layer.provide(
          Layer.merge(
            Layer.succeed(PluginFiles, files.service),
            fakeSessions(() => world.sessions ?? []),
          ),
        ),
      ),
      Layer.succeed(
        ScriptTests,
        ScriptTests.of({
          make: () => Effect.die("not used"),
          unlisted: Stream.make(Object.values(world.tests ?? {}).map(testDefOf)),
          get: (name) => Effect.succeed(world.tests?.[name] ?? null),
          editorOf: (name) =>
            world.tests?.[name] === undefined ? null : `/editor-of/${world.tests[name].script}`,
          sweep: Effect.void,
        }),
      ),
      Path.layer,
    )
    const kind = yield* makeScriptKind.pipe(Effect.provide(layer))
    return yield* body({
      kind,
      disk,
      executions,
      granted,
      kept,
      files,
      approvedDigest: (name) =>
        (files.held.get(APPROVALS_FILE) as ApprovalsFile | undefined)?.scripts[name]?.digest,
    })
  })

const start = (kind: ActionKind, scope: RunScope) => Effect.scoped(kind.start(scope))

/** The key of the sentence a start failed with; `null` when it did not fail. */
const failure = (exit: Exit.Exit<void, RunFailed | RunInterrupted>) =>
  Exit.isFailure(exit)
    ? Option.match(Exit.findErrorOption(exit), {
        onNone: () => "died",
        onSome: (error) => keyOf(error.message),
      })
    : null

/** A plugin's trigger: nobody is behind its runs. */
const TRIGGER = { _tag: "Trigger", trigger: "probe/alone" } as const

const launched = (name: string, answers: ScopeAnswers, patch: Partial<Run> = {}) =>
  recordingScope(runOf(name, patch), answers)

describe("the script kind", () => {
  it.effect("lists the scripts as actions, each with its editor", () =>
    withKind({}, ({ kind }) =>
      Effect.gen(function* () {
        assert.strictEqual(kind.kind, "script")
        const defs = Option.getOrElse(yield* Stream.runHead(kind.definitions), () => [])
        assert.deepStrictEqual(
          defs.map((def) => [def.name, def.digest, kind.editorOf?.(def)]),
          [["ready", digestOfFingerprints(SAVED), "/p/scripts/s/ready"]],
        )
        assert.strictEqual(scriptEditorRoute("ready"), "/p/scripts/s/ready")
        // After a restart a run of a script is interrupted: nothing follows a process that is gone.
        assert.isUndefined(kind.reattach)
        assert.isUndefined(kind.resume)
      }),
    ),
  )
})

describe("a run I launched", () => {
  it.effect("starts the script and records its folder as approved", () =>
    withKind({}, ({ kind, executions, approvedDigest }) =>
      Effect.gen(function* () {
        const inputs: ReadonlyArray<ResolvedInput> = [
          { name: "branch", value: "main", source: "typed", trust: "own" },
        ]
        const target = { kind: "probe.note", id: "1", label: "note#1" }
        const { scope, calls, of } = launched(
          "ready",
          { behind: "me" },
          { inputs, targets: { target: [target] } },
        )
        yield* start(kind, scope)
        assert.strictEqual(executions.length, 1)
        const [execution] = executions
        assert.deepStrictEqual(
          {
            name: execution?.name,
            folder: execution?.folder,
            cwd: execution?.cwd,
            place: execution?.place,
            inputs: execution?.inputs,
            target: execution?.target,
            modules: execution?.modules,
            timeout: execution?.timeout,
          },
          {
            name: "ready",
            folder: "/project/scripts/ready",
            cwd: "/w/api",
            place: { runId: "run-1", workspaceDir: "/home/me/api", checkoutDir: "/w/api" },
            inputs: { branch: "main" },
            target,
            modules: { actions: "/types/actions.mjs" },
            timeout: 30,
          },
        )
        assert.strictEqual(approvedDigest("ready"), digestOfFingerprints(SAVED))
        // Nothing asked: I launched it.
        assert.deepStrictEqual(of("confirm"), [])
        assert.deepStrictEqual(
          calls.filter((call) => call._tag === "output"),
          [{ _tag: "output", name: "count", value: 2 }],
        )
      }),
    ),
  )

  it.effect("approves the folder as it is now, over what I approved before", () =>
    withKind(
      { disk: { folders: { ready: PULLED } }, approved: { ready: SAVED } },
      ({ kind, approvedDigest }) =>
        Effect.gen(function* () {
          yield* start(kind, launched("ready", { behind: "me" }).scope)
          assert.strictEqual(approvedDigest("ready"), digestOfFingerprints(PULLED))
        }),
    ),
  )

  it.effect("starts nothing, and approves nothing, while Claude is in a turn in its folder", () =>
    withKind(
      {
        disk: { folders: { ready: PULLED } },
        approved: { ready: SAVED },
        sessions: [authorOf("ready", "running")],
      },
      ({ kind, executions, files, approvedDigest }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("ready", { behind: "me" })
          assert.strictEqual(
            failure(yield* Effect.exit(start(kind, scope))),
            "scripts.guard.authorWriting",
          )
          assert.deepStrictEqual(executions, [])
          assert.deepStrictEqual(of("confirm"), [])
          assert.strictEqual(files.writes.size, 0)
          assert.strictEqual(approvedDigest("ready"), digestOfFingerprints(SAVED))
        }),
    ),
  )

  it.effect("starts as usual while Claude is in a turn, when the folder is as I approved it", () =>
    withKind(
      { approved: { ready: SAVED }, sessions: [authorOf("ready", "running")] },
      ({ kind, executions, files }) =>
        Effect.gen(function* () {
          yield* start(kind, launched("ready", { behind: "me" }).scope)
          assert.strictEqual(executions.length, 1)
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  it.effect("starts a script it launches as a step, and approves nothing for it", () =>
    withKind(
      {
        disk: { folders: { ready: SAVED, other: PULLED } },
        runs: [runOf("ready", { id: "top" })],
        // A step approves nothing: Claude's turn in its folder changes nothing to it.
        sessions: [authorOf("other", "running")],
      },
      ({ kind, executions, files }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("other", { behind: "me" }, { parent: "top" })
          yield* start(kind, scope)
          assert.deepStrictEqual(
            executions.map((one) => one.name),
            ["other"],
          )
          assert.deepStrictEqual(of("confirm"), [])
          // A script launched it, not me: no call of a script approves a script.
          assert.strictEqual(files.writes.size, 0)
          assert.isFalse(files.held.has(APPROVALS_FILE))
        }),
    ),
  )
})

describe("a script that uses variables of the project", () => {
  const devs = (value: ReadonlyArray<string>, approved: boolean): ProjectVariable => ({
    name: "backendDevs",
    description: "",
    type: { list: "string" },
    value,
    approved,
    digest: value.join(),
  })
  const MINE = devs(["ada"], true)
  const PULLED_VALUE = devs(["mallory"], false)
  const writes = ["probe.post_note"]
  const approved = { ready: SAVED }
  const alone: Partial<Run> = { launchedBy: TRIGGER }

  it.effect("starts alone, its writes approved, with the values as I approved them", () =>
    withKind({ approved, disk: { writes, variables: [MINE] } }, ({ kind, executions, granted }) =>
      Effect.gen(function* () {
        const { scope, of } = launched("ready", { behind: "nobody" }, alone)
        yield* start(kind, scope)
        assert.deepStrictEqual(of("confirm"), [])
        assert.deepStrictEqual(granted, [writes])
        assert.deepStrictEqual(executions[0]?.variables, [MINE])
      }),
    ),
  )

  it.effect("waits for me once a value changed, shows it, and approves it for this run only", () =>
    withKind(
      { approved, disk: { writes, variables: [PULLED_VALUE] } },
      ({ kind, executions, granted, files }) =>
        Effect.gen(function* () {
          const no = launched("ready", { behind: "nobody" }, alone)
          assert.strictEqual(
            failure(yield* Effect.exit(start(kind, no.scope))),
            "scripts.guard.variablesRefused",
          )
          assert.deepStrictEqual(executions, [])
          const card = JSON.stringify(no.of("confirm"))
          assert.include(card, "scripts.guard.variables")
          assert.include(card, "backendDevs")
          assert.include(card, "mallory")

          for (let time = 0; time < 2; time++) {
            const yes = launched("ready", { behind: "nobody", confirms: ["allow"] }, alone)
            yield* start(kind, yes.scope)
            assert.strictEqual(yes.of("confirm").length, 1)
          }
          assert.deepStrictEqual(granted, [writes, writes])
          assert.deepStrictEqual(executions[0]?.variables, [PULLED_VALUE])
          // The folder was approved already, and a variable is never approved from here.
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  it.effect("asks again when a value moved while the card waited", () =>
    withKind(
      { approved, disk: { writes, variables: [PULLED_VALUE] } },
      ({ kind, disk, executions }) =>
        Effect.gen(function* () {
          const later = devs(["eve"], false)
          const { scope, of } = launched(
            "ready",
            {
              behind: "nobody",
              confirms: [
                () => {
                  disk.variables = [later]
                  return "allow"
                },
                "allow",
              ],
            },
            alone,
          )
          yield* start(kind, scope)
          assert.strictEqual(of("confirm").length, 2)
          assert.include(JSON.stringify(of("confirm")[1]), "eve")
          assert.deepStrictEqual(executions[0]?.variables, [later])
        }),
    ),
  )
})

describe("a test of what the editor shows", () => {
  const TEST: ScriptTest = {
    name: "~test-abc123",
    script: "ready",
    draft: null,
    folder: "/data/scripts/tests/abc123",
    fingerprints: PULLED,
    file: { ...FILE, title: "Ready", writes: ["probe.post_note"] },
    target: null,
    variables: [],
    madeAt: 0,
  }

  it.effect("is an action only I launch, titled as a test, whose editor is the script's", () =>
    withKind({ tests: { [TEST.name]: TEST } }, ({ kind }) =>
      Effect.gen(function* () {
        const listed = Option.getOrElse(yield* Stream.runHead(kind.definitions), () => [])
        assert.notInclude(
          listed.map((def) => def.name),
          TEST.name,
        )
        const [def] = Option.getOrElse(
          yield* Stream.runHead(kind.unlisted ?? Stream.empty),
          () => [],
        )
        assert.deepStrictEqual(
          [def?.name, def?.label, def?.digest, def?.issues],
          [
            TEST.name,
            ScriptMessages.text("test.label", { title: "Ready" }),
            digestOfFingerprints(PULLED),
            [],
          ],
        )
        assert.strictEqual(def === undefined ? null : kind.editorOf?.(def), "/editor-of/ready")
      }),
    ),
  )

  it.effect("runs its copy, approves nothing, grants no write, and keeps a copy of the state", () =>
    withKind(
      { tests: { [TEST.name]: TEST }, disk: { writes: ["probe.post_note"] } },
      ({ kind, executions, granted, kept, files }) =>
        Effect.gen(function* () {
          const { scope, of } = launched(TEST.name, {})
          yield* start(kind, scope)
          const [execution] = executions
          assert.deepStrictEqual(
            [execution?.folder, execution?.files, execution?.packagesFrom],
            [TEST.folder, PULLED, "/project/scripts/ready"],
          )
          assert.deepStrictEqual(granted, [[]])
          assert.deepStrictEqual(kept, ["copy of ready"])
          assert.deepStrictEqual(of("confirm"), [])
          assert.strictEqual(files.writes.size, 0, "nothing approved")
        }),
    ),
  )

  it.effect("is refused to a rule or a plugin, and once its copy was cleared", () =>
    withKind({ tests: { [TEST.name]: TEST } }, ({ kind, executions }) =>
      Effect.gen(function* () {
        const alone = launched(TEST.name, { behind: "rule" })
        assert.strictEqual(
          failure(yield* Effect.exit(start(kind, alone.scope))),
          "scripts.guard.testByMe",
        )
        const gone = launched("~test-gone99", {})
        assert.strictEqual(
          failure(yield* Effect.exit(start(kind, gone.scope))),
          "scripts.test.gone",
        )
        assert.strictEqual(executions.length, 0)
      }),
    ),
  )
})

describe("a run a rule or a plugin launched alone", () => {
  it.effect("starts for a plugin's trigger too when its folder is as I approved it", () =>
    withKind(
      { approved: { ready: SAVED }, disk: { writes: ["probe.post_note"] } },
      ({ kind, executions, granted, files }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("ready", { behind: "nobody" }, { launchedBy: TRIGGER })
          yield* start(kind, scope)
          assert.strictEqual(executions.length, 1)
          assert.deepStrictEqual(granted, [["probe.post_note"]])
          assert.deepStrictEqual(of("confirm"), [])
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  it.effect("waits on a card that names the plugin, or my automation, that started it", () =>
    withKind(
      {
        disk: { folders: { ready: PULLED }, writes: ["probe.post_note"] },
        approved: { ready: SAVED },
        runs: [runOf("other", { id: "top", launchedBy: TRIGGER })],
      },
      ({ kind, executions, files }) =>
        Effect.gen(function* () {
          const rule = {
            _tag: "Rule",
            rule: "core/notes",
            event: "e",
            depth: 1,
          } as const
          const runs = [
            launched("ready", { behind: "nobody" }, { launchedBy: TRIGGER }),
            // A step names who launched the top of its parents, not the run above it.
            launched(
              "ready",
              { behind: "nobody" },
              { parent: "top", launchedBy: { _tag: "Run", run: "top", step: "script#1" } },
            ),
            launched("ready", { behind: "rule" }, { launchedBy: rule }),
          ]
          const said: Array<unknown> = []
          for (const { scope, of } of runs) {
            const exit = yield* Effect.exit(start(kind, scope))
            assert.strictEqual(failure(exit), "scripts.guard.changedRefused")
            said.push(
              of("confirm")[0]?.request.preview.facts.map((fact) => [
                keyOf(fact.label),
                fact.value,
              ]),
            )
          }
          const rest = [
            ["scripts.guard.files", "script.ts"],
            ["scripts.guard.write", "probe.post_note"],
          ]
          assert.deepStrictEqual(said, [
            [["scripts.guard.byPlugin", "probe/alone"], ...rest],
            [["scripts.guard.byPlugin", "probe/alone"], ...rest],
            [["scripts.guard.byAutomation", "notes"], ...rest],
          ])
          assert.deepStrictEqual(executions, [])
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  it.effect("starts a script as I approved it, asking nothing and recording nothing", () =>
    withKind({ approved: { ready: SAVED } }, ({ kind, executions, files }) =>
      Effect.gen(function* () {
        const { scope, of } = launched("ready", { behind: "rule" })
        yield* start(kind, scope)
        assert.strictEqual(executions.length, 1)
        assert.deepStrictEqual(of("confirm"), [])
        assert.strictEqual(files.writes.size, 0)
      }),
    ),
  )

  it.effect("waits on a card naming the files that changed, and ends when I say no", () =>
    withKind(
      { disk: { folders: { ready: PULLED } }, approved: { ready: SAVED } },
      ({ kind, executions, files, approvedDigest }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("ready", { behind: "rule", confirms: ["deny"] })
          const exit = yield* Effect.exit(start(kind, scope))
          assert.strictEqual(failure(exit), "scripts.guard.changedRefused")
          const [card] = of("confirm")
          assert.strictEqual(of("confirm").length, 1)
          assert.deepStrictEqual(card?.request.preview, {
            operation: START_OPERATION,
            label: {
              key: "scripts.guard.changed",
              params: { name: "ready" },
            },
            target: null,
            text: "[ready](#/p/scripts/s/ready)",
            facts: [{ label: { key: "scripts.guard.files" }, value: "script.ts" }],
          })
          assert.deepStrictEqual(
            [card?.request.allow, card?.request.deny].map((text) =>
              text === undefined ? null : keyOf(text),
            ),
            ["scripts.guard.run", "scripts.guard.skip"],
          )
          // Nothing started, and my no approves nothing: the next firing asks again.
          assert.deepStrictEqual(executions, [])
          assert.strictEqual(files.writes.size, 0)
          assert.strictEqual(approvedDigest("ready"), digestOfFingerprints(SAVED))
        }),
    ),
  )

  it.effect("approves the folder and starts when I say yes, and asks no more after", () =>
    withKind(
      { disk: { folders: { ready: PULLED } }, approved: { ready: SAVED } },
      ({ kind, executions, approvedDigest }) =>
        Effect.gen(function* () {
          const first = launched("ready", { behind: "rule", confirms: ["allow"] })
          yield* start(kind, first.scope)
          assert.strictEqual(first.of("confirm").length, 1)
          assert.strictEqual(executions.length, 1)
          assert.strictEqual(approvedDigest("ready"), digestOfFingerprints(PULLED))

          const second = launched("ready", { behind: "rule" })
          yield* start(kind, second.scope)
          assert.deepStrictEqual(second.of("confirm"), [])
          assert.strictEqual(executions.length, 2)
        }),
    ),
  )

  it.effect("asks about a script I never ran nor saved on this machine, naming its files", () =>
    withKind({}, ({ kind, executions }) =>
      Effect.gen(function* () {
        const { scope, of } = launched("ready", { behind: "rule" })
        const exit = yield* Effect.exit(start(kind, scope))
        assert.strictEqual(failure(exit), "scripts.guard.unseenRefused")
        assert.deepStrictEqual(of("confirm")[0]?.request.preview.label, {
          key: "scripts.guard.unseen",
          params: { name: "ready" },
        })
        assert.deepStrictEqual(executions, [])
      }),
    ),
  )

  it.effect(
    "asks again when the folder changed while the card waited: my yes is to what it named",
    () =>
      withKind({ approved: { ready: SAVED } }, ({ kind, disk, executions, approvedDigest }) =>
        Effect.gen(function* () {
          disk.folders = { ready: PULLED }
          const { scope, of } = launched("ready", {
            behind: "rule",
            confirms: [
              // A pull lands between the card and my answer.
              () => {
                disk.folders = { ready: PULLED_AGAIN }
                return "allow"
              },
              "allow",
            ],
          })
          yield* start(kind, scope)
          assert.strictEqual(of("confirm").length, 2)
          // What runs is what the last card named, and nothing in between was approved.
          assert.strictEqual(approvedDigest("ready"), digestOfFingerprints(PULLED_AGAIN))
          assert.strictEqual(executions.length, 1)
        }),
      ),
  )

  it.effect("holds a step of its run to the same approval", () =>
    withKind(
      {
        disk: { folders: { ready: SAVED, other: PULLED } },
        approved: { ready: SAVED },
        runs: [runOf("ready", { id: "top" })],
      },
      ({ kind, executions, files }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("other", { behind: "rule" }, { parent: "top" })
          const exit = yield* Effect.exit(start(kind, scope))
          assert.strictEqual(failure(exit), "scripts.guard.unseenRefused")
          assert.strictEqual(of("confirm").length, 1)
          assert.deepStrictEqual(executions, [])
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )
})

describe("the writes a run may make without asking me", () => {
  const WRITES = ["probe.post_note"]

  it.effect("are those the folder declares, once I launch it as I approved it", () =>
    withKind(
      { disk: { writes: [...WRITES, ...WRITES] }, approved: { ready: SAVED } },
      ({ kind, granted, files }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("ready", { behind: "me" })
          yield* start(kind, scope)
          assert.deepStrictEqual(granted, [WRITES])
          assert.deepStrictEqual(of("confirm"), [])
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  it.effect("are shown before my own launch approves them, by their label", () =>
    withKind(
      {
        disk: { folders: { ready: PULLED }, writes: ["probe.post_note", "probe.close_note"] },
        approved: { ready: SAVED },
      },
      ({ kind, executions, granted, approvedDigest, files }) =>
        Effect.gen(function* () {
          // No: nothing starts, and my launch approved nothing.
          const no = launched("ready", { behind: "me", confirms: ["deny"] })
          assert.strictEqual(
            failure(yield* Effect.exit(start(kind, no.scope))),
            "scripts.guard.changedRefused",
          )
          assert.deepStrictEqual(executions, [])
          assert.strictEqual(files.writes.size, 0)

          const yes = launched("ready", { behind: "me", confirms: ["allow"] })
          yield* start(kind, yes.scope)
          assert.deepStrictEqual(yes.of("confirm")[0]?.request.preview.facts, [
            { label: { key: "scripts.guard.files" }, value: "script.ts" },
            {
              label: { key: "scripts.guard.write", params: { label: literal("Post on a note") } },
              value: "probe.post_note",
            },
            {
              label: { key: "scripts.guard.write", params: { label: literal("Close a note") } },
              value: "probe.close_note",
            },
          ])
          assert.deepStrictEqual(granted, [["probe.post_note", "probe.close_note"]])
          assert.strictEqual(approvedDigest("ready"), digestOfFingerprints(PULLED))
        }),
    ),
  )

  it.effect("are not approved by my yes while Claude is in a turn in the folder", () =>
    withKind(
      {
        disk: { folders: { ready: PULLED }, writes: WRITES },
        approved: { ready: SAVED },
        sessions: [authorOf("ready", "waiting")],
      },
      ({ kind, executions, granted, files }) =>
        Effect.gen(function* () {
          for (const behind of ["me", "rule"] as const) {
            const { scope, of } = launched("ready", { behind, confirms: ["allow"] })
            assert.strictEqual(
              failure(yield* Effect.exit(start(kind, scope))),
              "scripts.guard.authorWriting",
            )
            assert.strictEqual(of("confirm").length, 1)
          }
          assert.deepStrictEqual(executions, [])
          assert.deepStrictEqual(granted, [])
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  it.effect("are none for a step of my run whose folder I did not approve: each asks", () =>
    withKind(
      {
        disk: { folders: { ready: SAVED, other: PULLED }, writes: WRITES },
        approved: { ready: SAVED },
        runs: [runOf("ready", { id: "top" })],
      },
      ({ kind, executions, granted, files }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("other", { behind: "me" }, { parent: "top" })
          yield* start(kind, scope)
          assert.strictEqual(executions.length, 1)
          assert.deepStrictEqual(granted, [[]])
          assert.deepStrictEqual(of("confirm"), [])
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  it.effect("are those of the card I said yes to, whatever the folder declared since", () =>
    withKind(
      { disk: { folders: { ready: PULLED }, writes: WRITES }, approved: { ready: SAVED } },
      ({ kind, disk, executions, granted, approvedDigest }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("ready", {
            behind: "rule",
            confirms: [
              // While the card waits, a pull declares one more write.
              () => {
                disk.folders = { ready: PULLED_AGAIN }
                disk.writes = ["probe.post_note", "probe.close_note"]
                return "allow"
              },
              () => {
                assert.strictEqual(executions.length, 0)
                return "allow"
              },
            ],
          })
          yield* start(kind, scope)
          // Asked again, on a card that names it: the first yes was not to that.
          const named = of("confirm").map(({ request }) =>
            request.preview.facts
              .filter((fact) => keyOf(fact.label) === "scripts.guard.write")
              .map((fact) => fact.value),
          )
          assert.deepStrictEqual(named, [WRITES, ["probe.post_note", "probe.close_note"]])
          assert.deepStrictEqual(granted, [["probe.post_note", "probe.close_note"]])
          assert.strictEqual(approvedDigest("ready"), digestOfFingerprints(PULLED_AGAIN))
          // What runs is the files that card named: the loader refuses any other content.
          assert.deepStrictEqual(executions[0]?.files, PULLED_AGAIN)
        }),
    ),
  )

  it.effect("are judged again by the next run: a yes is to one folder", () =>
    withKind({ disk: { writes: WRITES }, approved: { ready: SAVED } }, ({ kind, disk, granted }) =>
      Effect.gen(function* () {
        yield* start(kind, launched("ready", { behind: "rule" }).scope)
        disk.folders = { ready: PULLED }
        const next = launched("ready", { behind: "rule" })
        assert.strictEqual(
          failure(yield* Effect.exit(start(kind, next.scope))),
          "scripts.guard.changedRefused",
        )
        assert.strictEqual(next.of("confirm").length, 1)
        assert.deepStrictEqual(granted, [WRITES])
      }),
    ),
  )

  it.effect("keep the script from launching when one is no write of this Daive", () =>
    withKind(
      { disk: { writes: ["probe.ghost", "probe.read_note"] }, approved: { ready: SAVED } },
      ({ kind, executions }) =>
        Effect.gen(function* () {
          const defs = Option.getOrElse(yield* Stream.runHead(kind.definitions), () => [])
          assert.deepStrictEqual(
            defs[0]?.issues.map((issue) => [issue.at, issue.code]),
            [
              ["writes.0", "scripts.issue.writeUnknown"],
              ["writes.1", "scripts.issue.writeReads"],
            ],
          )
          const exit = yield* Effect.exit(start(kind, launched("ready", { behind: "me" }).scope))
          assert.strictEqual(failure(exit), "scripts.end.hasIssues")
          assert.deepStrictEqual(executions, [])
        }),
    ),
  )
})

describe("what keeps a script from starting, whoever launched it", () => {
  it.effect("is its problems, and a folder that is gone", () =>
    withKind(
      { disk: { issues: [{ code: "scripts.issue.descriptionEmpty", at: "description" }] } },
      ({ kind, executions, files }) =>
        Effect.gen(function* () {
          for (const behind of ["me", "rule"] as const) {
            const exit = yield* Effect.exit(start(kind, launched("ready", { behind }).scope))
            assert.strictEqual(failure(exit), "scripts.end.hasIssues")
          }
          const gone = yield* Effect.exit(start(kind, launched("gone", { behind: "me" }).scope))
          assert.strictEqual(failure(gone), "scripts.refused.unknown")
          assert.deepStrictEqual(executions, [])
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  it.effect("is launching itself, directly or through another script", () =>
    withKind(
      {
        runs: [runOf("ready", { id: "top" }), runOf("other", { id: "mid", parent: "top" })],
      },
      ({ kind, executions, files }) =>
        Effect.gen(function* () {
          for (const parent of ["top", "mid"]) {
            const { scope } = launched("ready", { behind: "me" }, { parent })
            const exit = yield* Effect.exit(start(kind, scope))
            assert.strictEqual(failure(exit), "scripts.guard.launchesItself")
          }
          assert.deepStrictEqual(executions, [])
          assert.strictEqual(files.writes.size, 0)
        }),
    ),
  )

  /** A chain of `length` runs of scripts `s1` … launching one another, the top first. */
  const chain = (length: number): ReadonlyArray<Run> =>
    Array.from({ length }, (_, index) =>
      runOf(`s${index + 1}`, { id: `r${index + 1}`, parent: index === 0 ? null : `r${index}` }),
    )

  it.effect("is a chain of scripts more than five deep", () =>
    withKind({ disk: { folders: { ready: SAVED } }, runs: chain(5) }, ({ kind, executions }) =>
      Effect.gen(function* () {
        assert.strictEqual(SCRIPT_LIMITS.maxDepth, 5)
        // The fifth script of a chain starts.
        const fifth = launched("ready", { behind: "me" }, { parent: "r4" })
        yield* start(kind, fifth.scope)
        assert.strictEqual(executions.length, 1)
        // The sixth does not.
        const sixth = launched("ready", { behind: "me" }, { parent: "r5" })
        const exit = yield* Effect.exit(start(kind, sixth.scope))
        assert.strictEqual(failure(exit), "scripts.guard.tooDeep")
        assert.strictEqual(executions.length, 1)
      }),
    ),
  )

  it.effect("is a chain whose top cannot be read: what cannot be counted is too deep", () => {
    // Parents that lead to one another, never to a top.
    const loop = [
      runOf("a", { id: "x", parent: "y", subject: { kind: "agent", name: "a" } }),
      runOf("b", { id: "y", parent: "x", subject: { kind: "agent", name: "b" } }),
    ]
    return withKind({ runs: loop }, ({ kind, executions }) =>
      Effect.gen(function* () {
        const { scope } = launched("ready", { behind: "me" }, { parent: "x" })
        const exit = yield* Effect.exit(start(kind, scope))
        assert.strictEqual(failure(exit), "scripts.guard.tooDeep")
        assert.deepStrictEqual(executions, [])
      }),
    )
  })
})

describe("what a script returned", () => {
  it.effect("fails the run with the script's own end", () =>
    withKind(
      {
        result: Effect.fail(
          new ScriptFailed({
            message: ScriptMessages.text("end.exited", { code: 3 }),
            exit: { code: 3, signal: null },
          }),
        ),
      },
      ({ kind }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("ready", { behind: "me" })
          const exit = yield* Effect.exit(start(kind, scope))
          assert.strictEqual(failure(exit), "scripts.end.exited")
          assert.deepStrictEqual(of("output"), [])
        }),
    ),
  )

  it.effect("names the target an output wrote as text, or fails when Daive knows none", () =>
    Effect.gen(function* () {
      yield* withKind(
        { result: Effect.succeed({ outputs: { count: 1 }, unparsed: { note: "note#1" } }) },
        ({ kind }) =>
          Effect.gen(function* () {
            const { scope, of } = launched("ready", { behind: "me" })
            yield* start(kind, scope)
            assert.deepStrictEqual(
              of("output").map((call) => [call.name, call.value]),
              [
                ["count", 1],
                ["note", { kind: "probe.note", id: "1", label: "note#1" }],
              ],
            )
          }),
      )
      yield* withKind(
        { result: Effect.succeed({ outputs: { count: 1 }, unparsed: { note: "nowhere!9" } }) },
        ({ kind }) =>
          Effect.gen(function* () {
            const { scope, of } = launched("ready", { behind: "me" })
            const exit = yield* Effect.exit(start(kind, scope))
            assert.strictEqual(failure(exit), "scripts.output.unparsed")
            assert.deepStrictEqual(of("output"), [])
          }),
      )
    }),
  )

  it.effect("fails with a sentence when its outputs are past what a run keeps", () =>
    withKind(
      {
        result: Effect.succeed({
          outputs: { count: 1, text: "x".repeat(OUTPUT_LIMITS.json + 1) },
          unparsed: {},
        }),
      },
      ({ kind }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("ready", { behind: "me" })
          const exit = yield* Effect.exit(start(kind, scope))
          assert.strictEqual(failure(exit), "scripts.output.tooLarge")
          assert.deepStrictEqual(of("output"), [])
        }),
    ),
  )

  it.effect("logs what is not one of its outputs", () =>
    withKind(
      {
        result: Effect.succeed({
          outputs: { count: 2 },
          unparsed: {},
          returned: { count: 2, seen: ["a"] },
        }),
      },
      ({ kind }) =>
        Effect.gen(function* () {
          const { scope, of } = launched("ready", { behind: "me" })
          yield* start(kind, scope)
          assert.deepStrictEqual(
            of("log").map((call) => call.line),
            ['returned {"seen":["a"]}'],
          )
        }),
    ),
  )

  it("is logged only for what its outputs do not hold", () => {
    const outputs: ReadonlyArray<OutputSpec> = FILE.outputs
    assert.isNull(returnedLine(undefined, outputs))
    assert.isNull(returnedLine(null, outputs))
    assert.isNull(returnedLine({ count: 2 }, outputs))
    assert.strictEqual(returnedLine("done", outputs), 'returned "done"')
    assert.strictEqual(returnedLine([1, 2], outputs), "returned [1,2]")
    assert.isTrue((returnedLine("x".repeat(40_000), outputs) ?? "").length < 17_000)
  })
})
