import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  type ConfirmWait,
  isEnded,
  isTextKey,
  newDraftId,
  plan,
  type Refused,
  type Run,
  type Subject,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  type Value,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Option, Stream } from "effect"
import { ScriptMessages } from "../src/messages.ts"
import type { ApprovalsFile } from "../src/server/domain/approvals.ts"
import {
  keepsCopy,
  TEST_PREFIX,
  testIdOf,
  testNameOf,
  UNLAUNCHED_KEPT_MS,
} from "../src/server/domain/tests.ts"
import { ScriptsPlugin } from "../src/shared/plugin.ts"
import type { ScriptFile } from "../src/shared/script.ts"
import { testInputsOf } from "../src/web/model/example.ts"
import { Probe } from "./fixtures/probe/src/shared/plugin.ts"

// The real app, real processes of Node: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

describe("a test's name and its copy", () => {
  it("is never a script's name, nor the start of one", () => {
    assert.strictEqual(testNameOf("abc123"), "~test-abc123")
    assert.strictEqual(testIdOf("~test-abc123"), "abc123")
    assert.isNull(testIdOf("abc123"))
    assert.notMatch(TEST_PREFIX, /^[a-z0-9]/)
  })

  it("keeps a copy a run may still load, and for an hour one made by this start", () => {
    const now = 10 * UNLAUNCHED_KEPT_MS
    assert.isTrue(keepsCopy({ madeAt: null, live: true, now }))
    assert.isFalse(keepsCopy({ madeAt: null, live: false, now }))
    assert.isTrue(keepsCopy({ madeAt: now - UNLAUNCHED_KEPT_MS + 1, live: false, now }))
    assert.isFalse(keepsCopy({ madeAt: now - UNLAUNCHED_KEPT_MS, live: false, now }))
    assert.isTrue(keepsCopy({ madeAt: 0, live: true, now }))
  })
})

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
const PROBE = fileURLToPath(new URL("./fixtures/probe", import.meta.url))

/**
 * A script that counts its runs in its state, says `word` through Probe's write when given one,
 * and says what it is (`kind`) and the count it saw.
 */
const FILE: ScriptFile = {
  version: 1,
  title: "Noter",
  description: "A script of the tests.",
  inputs: [{ name: "word", type: "string", label: { literal: "Word" }, required: false }],
  outputs: [
    {
      name: "said",
      type: "text",
      label: { literal: "Said" },
      description: "What it says.",
      required: false,
    },
  ],
  bindings: [],
  effects: "external",
  writes: ["probe.post_note"],
  timeout: 60,
}

const codeOf = (kind: string) =>
  [
    'import { postNote } from "daive:probe"',
    'import { state } from "daive:core"',
    'import { twice } from "./lib/twice.ts"',
    "",
    "export default async function (input) {",
    '  const count = ((await state.get("count")) ?? 0) + 1',
    '  await state.set("count", count)',
    '  if (input.word) await postNote("note#1", { body: input.word })',
    `  return { said: ${JSON.stringify(kind)} + " " + count + " " + twice(input.word ?? "") }`,
    "}",
    "",
  ].join("\n")

const HELPER = "export const twice = (word: string): string => word + word\n"

const scriptsClient = pluginClient(ScriptsPlugin)
const probeClient = pluginClient(Probe)

interface Ctx {
  readonly client: Effect.Success<typeof coreClient>
  readonly scripts: Effect.Success<typeof scriptsClient>
  readonly probe: Effect.Success<typeof probeClient>
  readonly workspace: string
  readonly home: string
}

const first = <A, E, R>(stream: Stream.Stream<A, E, R>, when: (value: A) => boolean = () => true) =>
  stream.pipe(
    Stream.filter(when),
    Stream.runHead,
    Effect.timeout("30 seconds"),
    Effect.map(Option.getOrThrow),
  )

/** The copies a test left from an earlier start of the server, before this one starts. */
const LEFT = "old123abc"

/** The real app with Scripts and Probe, a workspace `api`, and a copy left by an earlier start. */
const withApp = <A, E, R>(test: (ctx: Ctx) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "K-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home/api`, { recursive: true })
    mkdirSync(join(home, "data", "scripts", "tests", LEFT), { recursive: true })
    writeFileSync(join(home, "data", "scripts", "tests", LEFT, "script.ts"), "")
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      yield* first(client.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
        all.some((one) => one.id === id),
      )
      return yield* test({
        client,
        scripts: yield* scriptsClient,
        probe: yield* probeClient,
        workspace: id,
        home,
      })
    }).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN, PROBE] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Launches `subject` on the workspace as the launch dialog would, listed or not. */
const launch = (
  ctx: Ctx,
  subject: Subject,
  inputs: Readonly<Record<string, Value>> = {},
  on: ReadonlyArray<TargetRef> = [{ kind: WORKSPACE_KIND, id: ctx.workspace }],
) =>
  Effect.gen(function* () {
    const key = subjectKey(subject)
    const snapshot = yield* first(ctx.client.WatchCatalog(), (it: CatalogSnapshot) =>
      [...it.launchables, ...it.unlisted].some((one) => subjectKey(one.subject) === key),
    )
    const launchable = [...snapshot.launchables, ...snapshot.unlisted].find(
      (one) => subjectKey(one.subject) === key,
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* ctx.client.ListTargets({ refs: on })
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* first(ctx.client.WatchWorkspaces()),
      reads: {},
      choices: { inputs, workspace: null },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* ctx.client.Launch({ request: planned.request })).run.id
  })

const runWhen = (ctx: Ctx, id: string, when: (run: Run) => boolean) =>
  first(ctx.client.WatchRun({ id }), when)

const confirmOf = (run: Run): ConfirmWait | undefined =>
  run.waits.find((wait): wait is ConfirmWait => wait._tag === "Confirm")

/** Answers yes to each card of the run `id`, and gives it once it ended, and the cards it asked. */
const allowingAll = (ctx: Ctx, id: string) =>
  Effect.gen(function* () {
    let cards = 0
    while (true) {
      const run = yield* runWhen(
        ctx,
        id,
        (one) => confirmOf(one) !== undefined || isEnded(one.status),
      )
      const card = confirmOf(run)
      if (card === undefined) return { run, cards }
      cards += 1
      yield* ctx.client.AnswerWait({
        run: id,
        wait: card.id,
        answer: { _tag: "Confirm", allow: true },
      })
      yield* runWhen(ctx, id, (one) => !one.waits.some((wait) => wait.id === card.id))
    }
  })

const saidOf = (run: Run) => {
  assert.strictEqual(run.status, "succeeded", JSON.stringify(run.error))
  return String(run.outputs.said)
}

const approvals = (ctx: Ctx): ApprovalsFile["scripts"] => {
  const file = join(ctx.home, "data", "scripts", "approvals.json")
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as ApprovalsFile).scripts : {}
}

const stateOf = (ctx: Ctx, name: string) => {
  const file = join(ctx.home, "data", "scripts", "state", `${name}.json`)
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null
}

const testsFolder = (ctx: Ctx) => join(ctx.home, "data", "scripts", "tests")

describe("Test, in the editor", () => {
  it.live("runs a copy of what the editor shows as the script would, asking every write", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        // What an earlier start left is cleared when the server starts.
        assert.isFalse(existsSync(join(testsFolder(ctx), LEFT)))

        yield* ctx.scripts.SaveScript({
          previous: null,
          name: "noter",
          file: FILE,
          code: codeOf("saved"),
          base: null,
          force: false,
        })
        // A helper beside it: the folder declares writes, so my launch asks once, and my yes
        // approves it as it is then.
        const folder = join(ctx.home, "authored", "scripts", "noter")
        mkdirSync(join(folder, "lib"), { recursive: true })
        writeFileSync(join(folder, "lib", "twice.ts"), HELPER)
        const real = yield* launch(ctx, { kind: "script", name: "noter" })
        const ranReal = yield* allowingAll(ctx, real)
        assert.deepStrictEqual([saidOf(ranReal.run), ranReal.cards], ["saved 1 ", 1])
        assert.deepStrictEqual(stateOf(ctx, "noter")?.values, { count: 1 })
        const approved = approvals(ctx).noter?.digest
        assert.isDefined(approved)

        // What the editor shows, not saved: another code, the helper as it is on disk.
        const { subject } = yield* ctx.scripts.TestScript({
          script: "noter",
          draft: null,
          file: FILE,
          code: codeOf("edited"),
        })
        assert.strictEqual(subject.kind, "script")
        assert.isTrue(subject.name.startsWith(TEST_PREFIX))
        const snapshot = yield* first(ctx.client.WatchCatalog(), (it: CatalogSnapshot) =>
          it.unlisted.some((one) => one.subject.name === subject.name),
        )
        assert.isFalse(snapshot.launchables.some((one) => one.subject.name === subject.name))
        const offered = snapshot.unlisted.find((one) => one.subject.name === subject.name)
        assert.deepStrictEqual(
          offered?.label,
          ScriptMessages.text("test.label", { title: "Noter" }),
        )
        assert.strictEqual(offered?.editor, "/p/scripts/s/noter")

        // A declared write, on an approved folder: a test asks it all the same.
        const tested = yield* launch(ctx, subject, { word: "hey" })
        const ended = yield* allowingAll(ctx, tested)
        assert.strictEqual(saidOf(ended.run), "edited 2 heyhey")
        assert.strictEqual(ended.cards, 1)
        assert.deepStrictEqual(ended.run.label, offered?.label)
        assert.deepStrictEqual(
          (yield* ctx.probe.Posted()).map((one) => one.body),
          ["hey"],
        )

        // It read the script's state, kept its own, and approved nothing.
        assert.deepStrictEqual(stateOf(ctx, "noter")?.values, { count: 1 })
        assert.deepStrictEqual(approvals(ctx).noter?.digest, approved)
        assert.deepStrictEqual(Object.keys(approvals(ctx)), ["noter"])
        const again = yield* launch(ctx, { kind: "script", name: "noter" })
        assert.strictEqual(saidOf((yield* allowingAll(ctx, again)).run), "saved 2 ")
      }),
    ),
  )

  it.live(
    "keeps two tests apart, tests a draft with its helpers, and refuses one with problems",
    () =>
      withApp((ctx) =>
        Effect.gen(function* () {
          const { id } = yield* ctx.scripts.CreateScriptDraft({
            id: newDraftId(Date.now(), Math.random()),
            file: { ...FILE, writes: [] },
            code: codeOf("draft"),
            from: null,
            origin: null,
          })
          const draftFolder = join(ctx.home, "data", "scripts", "drafts", id)
          mkdirSync(join(draftFolder, "lib"), { recursive: true })
          writeFileSync(join(draftFolder, "lib", "twice.ts"), HELPER)

          const refused = yield* Effect.flip(
            ctx.scripts.TestScript({
              script: null,
              draft: id,
              file: { ...FILE, description: "" },
              code: codeOf("draft"),
            }),
          )
          const message = (refused as Refused).message
          assert.deepStrictEqual(
            isTextKey(message) ? message.key : null,
            "scripts.refused.testRefused",
          )
          assert.deepStrictEqual(
            ((refused as Refused).issues ?? []).map((one) => one.code),
            ["scripts.issue.descriptionEmpty"],
          )

          const one = yield* ctx.scripts.TestScript({
            script: null,
            draft: id,
            file: { ...FILE, title: "", writes: [] },
            code: codeOf("one"),
          })
          const two = yield* ctx.scripts.TestScript({
            script: null,
            draft: id,
            file: { ...FILE, title: "", writes: [] },
            code: codeOf("two"),
          })
          assert.notStrictEqual(one.subject.name, two.subject.name)
          const snapshot = yield* first(ctx.client.WatchCatalog(), (it: CatalogSnapshot) =>
            [one, two].every((test) =>
              it.unlisted.some((def) => def.subject.name === test.subject.name),
            ),
          )
          const offered = snapshot.unlisted.find((def) => def.subject.name === one.subject.name)
          assert.deepStrictEqual(offered?.label, ScriptMessages.text("test.labelNew"))
          assert.strictEqual(offered?.editor, `/p/scripts/d/${id}`)

          const [first2, second] = yield* Effect.all(
            [launch(ctx, one.subject, { word: "a" }), launch(ctx, two.subject, { word: "b" })],
            { concurrency: "unbounded" },
          )
          const [ranOne, ranTwo] = yield* Effect.all(
            [allowingAll(ctx, first2), allowingAll(ctx, second)],
            { concurrency: "unbounded" },
          )
          assert.strictEqual(saidOf(ranOne.run), "one 1 aa")
          assert.strictEqual(saidOf(ranTwo.run), "two 1 bb")
          assert.deepStrictEqual([ranOne.cards, ranTwo.cards], [1, 1])

          // Each copy holds what the editor showed, and the draft's helper, never its own state.
          assert.deepStrictEqual(
            readdirSync(testsFolder(ctx)).toSorted(),
            [one, two].map((test) => testIdOf(test.subject.name)).toSorted(),
          )
          const copy = join(testsFolder(ctx), testIdOf(one.subject.name) ?? "")
          assert.strictEqual(readFileSync(join(copy, "lib", "twice.ts"), "utf8"), HELPER)
          assert.include(readFileSync(join(copy, "script.ts"), "utf8"), '"one"')
          assert.isFalse(existsSync(join(copy, ".daive")))
          assert.isNull(stateOf(ctx, one.subject.name))
          assert.deepStrictEqual(approvals(ctx), {})

          // Neither a draft nor a script: nothing to test.
          const nothing = yield* Effect.flip(
            ctx.scripts.TestScript({ script: null, draft: null, file: FILE, code: "" }),
          )
          const said = (nothing as Refused).message
          assert.strictEqual(isTextKey(said) ? said.key : null, "scripts.refused.testNothing")
        }),
      ),
  )

  it.live("runs on example data: a made-up target, no workspace, and every write still asks", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        // Launched on a note, whose body fills an input, on its branch.
        const file: ScriptFile = {
          ...FILE,
          bindings: [{ kind: "probe.note", inputs: { word: { from: "target", field: "body" } } }],
          placement: { _tag: "TargetBranch" },
          example: { word: "hey" },
        }
        const code = [
          'import { postNote, readNote } from "daive:probe"',
          'import { target } from "daive:core"',
          "export default async function (input) {",
          "  const { body } = await readNote(target)",
          '  await postNote("note#1", { body: input.word })',
          "  const failed = await postNote(target, { body: input.word }).catch((e) => e.message)",
          "  return { said: JSON.stringify([target, process.env.DAIVE_WORKSPACE_DIR ?? null, failed, body]) }",
          "}",
        ].join("\n")
        const { id } = yield* ctx.scripts.CreateScriptDraft({
          id: newDraftId(Date.now(), Math.random()),
          file,
          code,
          from: null,
          origin: null,
        })
        const source = { script: null, draft: id, file, code }
        const { subject } = yield* ctx.scripts.TestScript({ ...source, example: true })
        const run = yield* launch(ctx, subject, testInputsOf(file), [])
        const ended = yield* allowingAll(ctx, run)
        const [target, workspaceDir, failed, body] = JSON.parse(saidOf(ended.run))
        assert.deepStrictEqual(target, { kind: "probe.note", id: "example", label: "example" })
        assert.isNull(workspaceDir)
        // A read of the made-up note is made up from its type: the plugin is never asked.
        assert.strictEqual(body, "A few lines of text.")
        assert.isFalse(ended.run.readOutside)
        // The write on a real note asked, though the script declares it; the made-up one goes nowhere.
        assert.strictEqual(ended.cards, 1)
        assert.match(failed, /probe\.post_note.*made-up target.*nothing was written/)
        assert.deepStrictEqual(yield* ctx.probe.Posted(), [{ note: "1", body: "hey" }])
        assert.deepStrictEqual(ended.run.targets, {})
        assert.isNull(ended.run.placement.workspace)
        assert.deepStrictEqual(approvals(ctx), {})

        // Without it, the test is launched as the script is: on a note I pick.
        const real = yield* ctx.scripts.TestScript(source)
        const snapshot = yield* first(ctx.client.WatchCatalog(), (it: CatalogSnapshot) =>
          it.unlisted.some((one) => one.subject.name === real.subject.name),
        )
        const offered = snapshot.unlisted.find((one) => one.subject.name === real.subject.name)
        assert.deepStrictEqual(offered?.bindings, file.bindings)
      }),
    ),
  )
})

describe("a script that needs no workspace", () => {
  it.live(
    "is launched on nothing, asks Claude nothing about where, and runs in its own folder",
    () =>
      withApp((ctx) =>
        Effect.gen(function* () {
          const file: ScriptFile = {
            ...FILE,
            title: "Nowhere",
            inputs: [],
            writes: [],
            placement: { _tag: "NoWorkspace" },
          }
          const code = [
            'import { readdirSync } from "node:fs"',
            'import { cwd } from "daive:core"',
            "export default async () => ({",
            "  said: JSON.stringify({",
            "    same: process.cwd() === cwd && process.env.DAIVE_CHECKOUT_DIR === cwd,",
            "    cwd,",
            "    files: readdirSync(cwd),",
            "    workspace: process.env.DAIVE_WORKSPACE_DIR ?? null,",
            "  }),",
            "})",
          ].join("\n")
          yield* ctx.scripts.SaveScript({
            previous: null,
            name: "nowhere",
            file,
            code,
            base: null,
            force: false,
          })
          const run = yield* launch(ctx, { kind: "script", name: "nowhere" }, {}, [])
          const { run: ended } = yield* allowingAll(ctx, run)
          assert.deepStrictEqual(JSON.parse(saidOf(ended)), {
            same: true,
            cwd: join(ctx.home, "runs", run),
            files: [],
            workspace: null,
          })
        }),
      ),
  )
})
