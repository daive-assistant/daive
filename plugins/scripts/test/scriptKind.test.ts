import {
  DEFAULT_WORKTREE_POLICY,
  literal,
  OUTPUT_LIMITS,
  type OutputSpec,
  Refused,
  type ResolvedInput,
  type Run,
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
import { Effect, Exit, Layer, Option, Stream } from "effect"
import { ScriptMessages } from "../src/messages.ts"
import { Approvals } from "../src/server/application/Approvals.ts"
import { EditorFiles } from "../src/server/application/EditorFiles.ts"
import { digestOfFingerprints } from "../src/server/application/folderFiles.ts"
import { ScriptCalls } from "../src/server/application/ScriptCalls.ts"
import {
  type ScriptExecution,
  ScriptFailed,
  type ScriptResult,
  ScriptRunner,
} from "../src/server/application/ScriptRunner.ts"
import { Scripts } from "../src/server/application/Scripts.ts"
import {
  makeScriptKind,
  returnedLine,
  scriptEditorRoute,
} from "../src/server/application/scriptKind.ts"
import {
  APPROVALS_FILE,
  type ApprovalsFile,
  START_OPERATION,
} from "../src/server/domain/approvals.ts"
import type { FileFingerprint } from "../src/server/domain/scriptFolder.ts"
import { SCRIPT_LIMITS, type ScriptFile, type ScriptInfo } from "../src/shared/script.ts"
import {
  fakeCatalog,
  fakeRuns,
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
  /** How many times a folder was read. */
  reads: number
}

const infoOf = (name: string, disk: Disk): ScriptInfo => ({
  name,
  file: FILE,
  digest: digestOfFingerprints(disk.folders[name] ?? []),
  issues: disk.issues,
})

const fakeScripts = (disk: Disk) => {
  const known = <A>(name: string, give: () => A) =>
    Effect.suspend(() => {
      disk.reads += 1
      return disk.folders[name] === undefined
        ? Effect.fail(new Refused({ message: ScriptMessages.text("refused.unknown", { name }) }))
        : Effect.succeed(give())
    })
  const notUsed = Effect.die("not used by the kind")
  return Scripts.of({
    folder: "/project/scripts",
    changes: Stream.make(Object.keys(disk.folders).map((name) => infoOf(name, disk))),
    list: Effect.succeed([]),
    get: (name) => known(name, () => infoOf(name, disk)),
    folderOf: (name) => known(name, () => `/project/scripts/${name}`),
    fingerprints: (name) => known(name, () => disk.folders[name] ?? []),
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
}

/** The kind over fakes: the process is a counter, the approvals a file in memory. */
const withKind = <A, E>(
  world: World,
  body: (ctx: {
    readonly kind: ActionKind
    readonly disk: Disk
    /** Every execution the runner was asked for: one per process that would start. */
    readonly executions: Array<ScriptExecution>
    readonly files: ReturnType<typeof memoryFiles>
    readonly approvedDigest: (name: string) => string | undefined
  }) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const disk: Disk = { folders: { ready: SAVED }, issues: [], reads: 0, ...world.disk }
    const executions: Array<ScriptExecution> = []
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
        ScriptCalls.of({ open: () => Effect.succeed(() => Effect.succeed(null)) }),
      ),
      Layer.succeed(Catalog, fakeCatalog({}, [note])),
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
                  addedAt: 0,
                })
              : Effect.fail(new Refused({ message: literal("No such workspace.") })),
          git: () => Effect.die("not used"),
        }),
      ),
      Approvals.layer.pipe(Layer.provide(Layer.succeed(PluginFiles, files.service))),
    )
    const kind = yield* makeScriptKind.pipe(Effect.provide(layer))
    return yield* body({
      kind,
      disk,
      executions,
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

describe("a run nobody is behind", () => {
  it.effect("never starts the script: it fails before anything is read or spawned", () =>
    withKind({ approved: { ready: SAVED } }, ({ kind, disk, executions, files }) =>
      Effect.gen(function* () {
        // A plugin's trigger, and a step of its run: approved or not, never.
        for (const patch of [{}, { parent: "run-0" }] satisfies ReadonlyArray<Partial<Run>>) {
          const { scope, calls } = launched("ready", { behind: "nobody" }, patch)
          const exit = yield* Effect.exit(start(kind, scope))
          assert.strictEqual(failure(exit), "scripts.guard.nobodyBehind")
          assert.deepStrictEqual(calls, [])
        }
        assert.deepStrictEqual(executions, [])
        assert.strictEqual(disk.reads, 0)
        assert.strictEqual(files.writes.size, 0)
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

  it.effect("starts a script it launches as a step, and approves nothing for it", () =>
    withKind(
      { disk: { folders: { ready: SAVED, other: PULLED } }, runs: [runOf("ready", { id: "top" })] },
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

describe("a run a rule launched alone", () => {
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
              params: { name: "ready", files: "script.ts" },
            },
            target: null,
            text: "[ready](/p/scripts/s/ready)",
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
          params: { name: "ready", files: "script.json, script.ts" },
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
