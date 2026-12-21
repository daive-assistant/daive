import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  type ConfirmWait,
  isEnded,
  plan,
  type Run,
  type Subject,
  subjectKey,
  type TargetLookup,
  type Value,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Option, Stream } from "effect"
import { ScriptMessages } from "../src/messages.ts"
import type { ApprovalsFile } from "../src/server/domain/approvals.ts"
import { ScriptsPlugin } from "../src/shared/plugin.ts"
import type { ScriptFile } from "../src/shared/script.ts"
import { Probe } from "./fixtures/probe/src/shared/plugin.ts"

// The real app, real processes of Node: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
const PROBE = fileURLToPath(new URL("./fixtures/probe", import.meta.url))

const FILE: ScriptFile = {
  version: 1,
  title: "Noter",
  description: "A script of the dry run tests.",
  inputs: [],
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
  writes: [],
  timeout: 60,
}

/** Counts its runs in its state, writes through Probe, and says whether `dryRun` was true. */
const CODE = [
  'import { postNote } from "daive:probe"',
  'import { dryRun, state } from "daive:core"',
  "",
  "export default async function (_input, daive) {",
  '  const count = ((await state.get("count")) ?? 0) + 1',
  '  await state.set("count", count)',
  '  await postNote("note#1", { body: "run " + count })',
  '  return { said: dryRun + " " + daive.dryRun + " " + count }',
  "}",
  "",
].join("\n")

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

const withApp = <A, E, R>(test: (ctx: Ctx) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "D-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home/api`, { recursive: true })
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

/** Launches `subject` on the workspace as the launch dialog would, as a dry run or not. */
const launch = (
  ctx: Ctx,
  subject: Subject,
  options: { readonly dry: boolean; readonly inputs?: Readonly<Record<string, Value>> },
) =>
  Effect.gen(function* () {
    const key = subjectKey(subject)
    const snapshot = yield* first(ctx.client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === key),
    )
    const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === key)
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* ctx.client.ListTargets({
      refs: [{ kind: WORKSPACE_KIND, id: ctx.workspace }],
    })
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* first(ctx.client.WatchWorkspaces()),
      reads: {},
      choices: { inputs: options.inputs ?? {}, workspace: null },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const request = options.dry ? { ...planned.request, shadow: true as const } : planned.request
    return (yield* ctx.client.Launch({ request })).run.id
  })

const confirmOf = (run: Run): ConfirmWait | undefined =>
  run.waits.find((wait): wait is ConfirmWait => wait._tag === "Confirm")

/** Answers yes to each card of the run `id`; gives the run once it ended, and the cards asked. */
const allowingAll = (ctx: Ctx, id: string) =>
  Effect.gen(function* () {
    let cards = 0
    while (true) {
      const run = yield* first(
        ctx.client.WatchRun({ id }),
        (one: Run) => confirmOf(one) !== undefined || isEnded(one.status),
      )
      const card = confirmOf(run)
      if (card === undefined) return { run, cards }
      cards += 1
      yield* ctx.client.AnswerWait({
        run: id,
        wait: card.id,
        answer: { _tag: "Confirm", allow: true },
      })
      yield* first(
        ctx.client.WatchRun({ id }),
        (one: Run) => !one.waits.some((w) => w.id === card.id),
      )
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

/** A helper added beside the script after its save: the folder is no longer as I approved it. */
const changeFolder = (ctx: Ctx, name: string) => {
  const folder = join(ctx.home, "authored", "scripts", name)
  mkdirSync(join(folder, "lib"), { recursive: true })
  writeFileSync(join(folder, "lib", "data.txt"), "changed\n")
}

const save = (ctx: Ctx, file: ScriptFile) =>
  ctx.scripts.SaveScript({
    previous: null,
    name: "noter",
    file,
    code: CODE,
    base: null,
    force: false,
  })

describe("a dry run of a script", () => {
  it.live("says what it does not hold before the launch, and offers the dry run", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const snapshot = yield* first(ctx.client.WatchCatalog())
        const kind = snapshot.actionKinds.find((one) => one.kind === "script")
        assert.isTrue(kind?.dryRuns)
        assert.deepStrictEqual(kind?.dryRunNotice, {
          before: ScriptMessages.text("dryRun.before"),
          after: ScriptMessages.text("dryRun.after"),
        })
      }),
    ),
  )

  it.live("holds its write, keeps its state and approves nothing, and knows it is dry", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        // Its write is not declared: a real run would ask. The folder changed since the save.
        yield* save(ctx, FILE)
        changeFolder(ctx, "noter")
        const before = approvals(ctx)

        const dry = yield* launch(ctx, { kind: "script", name: "noter" }, { dry: true })
        const ended = yield* allowingAll(ctx, dry)
        assert.strictEqual(saidOf(ended.run), "true true 1")
        assert.strictEqual(ended.cards, 0)
        assert.isTrue(ended.run.grant.shadow)
        assert.deepStrictEqual(yield* ctx.probe.Posted(), [])
        const held = yield* first(ctx.client.WatchWouldDos({ run: dry }))
        assert.deepStrictEqual(
          held.items.map((one) => [one.door, one.name]),
          [["function", "probe.post_note"]],
        )

        // The state did not move, and my launch approved nothing.
        assert.isNull(stateOf(ctx, "noter"))
        assert.deepStrictEqual(approvals(ctx), before)

        // A real run after it starts from the same state, asks as it would have, and approves.
        const real = yield* launch(ctx, { kind: "script", name: "noter" }, { dry: false })
        const ranReal = yield* allowingAll(ctx, real)
        assert.strictEqual(saidOf(ranReal.run), "false false 1")
        assert.strictEqual(ranReal.cards, 1)
        assert.deepStrictEqual(
          (yield* ctx.probe.Posted()).map((one) => one.body),
          ["run 1"],
        )
        assert.deepStrictEqual(stateOf(ctx, "noter")?.values, { count: 1 })
      }),
    ),
  )

  it.live("holds a write its folder declared and I approved, and leaves its state alone", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        yield* save(ctx, { ...FILE, writes: ["probe.post_note"] })
        const real = yield* launch(ctx, { kind: "script", name: "noter" }, { dry: false })
        const ranReal = yield* allowingAll(ctx, real)
        assert.strictEqual(saidOf(ranReal.run), "false false 1")
        const digest = approvals(ctx).noter?.digest
        assert.isDefined(digest)
        const posted = yield* ctx.probe.Posted()

        // Approved beforehand: a real run would not ask, and a dry run still sends nothing.
        const dry = yield* launch(ctx, { kind: "script", name: "noter" }, { dry: true })
        const ended = yield* allowingAll(ctx, dry)
        assert.strictEqual(saidOf(ended.run), "true true 2")
        assert.strictEqual(ended.cards, 0)
        assert.deepStrictEqual(yield* ctx.probe.Posted(), posted)
        assert.deepStrictEqual(stateOf(ctx, "noter")?.values, { count: 1 })
        assert.strictEqual(approvals(ctx).noter?.digest, digest)
      }),
    ),
  )

  it.live(
    "asks before the code of a folder that declares writes starts, and approves nothing",
    () =>
      withApp((ctx) =>
        Effect.gen(function* () {
          yield* save(ctx, { ...FILE, writes: ["probe.post_note"] })
          changeFolder(ctx, "noter")
          const before = approvals(ctx)

          const dry = yield* launch(ctx, { kind: "script", name: "noter" }, { dry: true })
          const ended = yield* allowingAll(ctx, dry)
          // The start card: its code acts for real, so it asks; the write itself is held, not asked.
          assert.strictEqual(ended.cards, 1)
          assert.strictEqual(saidOf(ended.run), "true true 1")
          assert.deepStrictEqual(yield* ctx.probe.Posted(), [])
          assert.deepStrictEqual(approvals(ctx), before)
          assert.isNull(stateOf(ctx, "noter"))
        }),
      ),
  )
})
