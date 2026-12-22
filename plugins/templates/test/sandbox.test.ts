import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  isEnded,
  NO_CHOICES,
  newDraftId,
  plan,
  type Run,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { BOARD, BROKEN, FORM, FOUND, KINDS, REPORT, SHOW_TEMPLATE } from "../src/sandbox/index.ts"
import { TemplatesPlugin } from "../src/shared/index.ts"
import { refusal } from "./fixtures.ts"

/** The team's example project, which lists Templates and Scripts. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: TEAM, seed: "ready" })),
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** Launches the action `kind:name` in the first workspace: its run's id. */
const launched = (kind: string, name: string, inputs: Run["request"]["inputs"] = {}) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const snapshot = yield* until(core.WatchCatalog(), (it) =>
      it.launchables.some(
        (one) => one.subject.kind === kind && one.subject.name === name && one.issues.length === 0,
      ),
    )
    const launchable = snapshot.launchables.find(
      (one) => one.subject.kind === kind && one.subject.name === name,
    )
    if (launchable === undefined) return yield* Effect.die("not launchable")
    const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
    const targets = yield* core.ListTargets({
      refs: [{ kind: WORKSPACE_KIND, id: workspaces[0]?.id ?? "" }],
    })
    const planned = plan({
      launchable,
      targets: targets.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: { ...NO_CHOICES, inputs },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* core.Launch({ request: planned.request })).run.id
  })

/** Launches the form or the page `name`: its run, once it waits for me. */
const show = (name: string, inputs: Run["request"]["inputs"] = {}) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const id = yield* launched("template", name, inputs)
    return yield* until(
      core.WatchRun({ id }),
      (it) => isEnded(it.status) || it.waits.some((wait) => wait._tag === "Kind" && wait.forMe),
    )
  })

const over = (id: string) =>
  Effect.flatMap(coreClient, (core) => until(core.WatchRun({ id }), (run) => isEnded(run.status)))

/** Sends `text` in the session `id` and gives what its turn did. */
const turnOf = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const entries = yield* core.WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
      Stream.runCollect,
      Effect.timeout("60 seconds"),
    )
    return [...entries].map((entry) => entry.event)
  })

describe("Templates in the team's sandbox", () => {
  it.live("lists the seeded ones, each with where it stands", () =>
    onReady(
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        const all = yield* until(templates.WatchTemplates(), (list) => list.length === 5)
        assert.deepStrictEqual(
          all.map((one) => [one.name, one.issues.length]).toSorted(),
          [BOARD, FORM, KINDS, BROKEN, REPORT].map((name) => [name, 0]).toSorted(),
        )
        for (const name of [BOARD, FORM, KINDS, REPORT]) {
          assert.strictEqual((yield* templates.CompileTemplate({ name }))._tag, "Compiled", name)
        }
        const broken = yield* templates.CompileTemplate({ name: BROKEN })
        assert.strictEqual(broken._tag, "Failed")
        if (broken._tag === "Failed") assert.include(broken.problems[0]?.message, "marked")
      }),
    ),
  )

  it.live("shows two in a conversation, one with what a script gives", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const templates = yield* pluginClient(TemplatesPlugin)
        const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
        yield* until(templates.WatchDataScripts(), (all) =>
          all.some((one) => one.name === "list-targets"),
        )
        const session = yield* core.CreateSession({ workspace: workspaces[0]?.id ?? "" })
        yield* core.SendToSession({
          id: session.id,
          text: `/conversation ${SHOW_TEMPLATE.id}`,
        })
        const events = yield* turnOf(session.id)
        const calls = events.flatMap((event) =>
          event._tag === "ToolUse" && event.tool.endsWith("templates_render") ? [event.id] : [],
        )
        const views = events.flatMap((event) =>
          event._tag === "ToolResult" && calls.includes(event.id) ? [event.text] : [],
        )
        assert.lengthOf(views, 2)
        const shown = yield* Effect.forEach(views, (text) => {
          const { view } = JSON.parse(text) as { readonly view: string }
          return templates.ListRender({ id: view })
        })
        assert.deepStrictEqual(shown[0]?.data as unknown, FOUND)
        assert.strictEqual(shown[0]?.now, "same")
        assert.isNull(shown[0]?.run)
        assert.strictEqual(shown[1]?.template, KINDS)
        assert.isNotNull(shown[1]?.run)
        assert.include(String(shown[1]?.data.kinds), "gitlab.merge_request")
        // The model is told that it was shown, not what it holds.
        assert.notInclude(views[1] ?? "", "gitlab.merge_request")
      }),
    ),
  )

  it.live("a form waits for me, refuses what it does not declare, and gives its outputs", () =>
    onReady(
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        const run = yield* show(FORM, { environment: "review-7" })
        assert.strictEqual(run.status, "waiting")
        const view = yield* templates.ListFormRender({ run: run.id })
        assert.strictEqual(view.inputs.environment, "review-7")
        assert.deepStrictEqual(
          view.outputs?.map((one) => one.name),
          ["environment", "options"],
        )

        const refused = yield* Effect.flip(
          templates.AnswerForm({
            run: run.id,
            answer: { _tag: "Success", outputs: { options: "fixtures", more: 1 } },
          }),
        )
        assert.deepStrictEqual(
          refused._tag === "Refused" ? refused.issues?.map((one) => one.at) : null,
          ["environment", "options", "more"],
        )

        const outputs = { environment: "review-7", options: ["fixtures"] }
        yield* templates.AnswerForm({ run: run.id, answer: { _tag: "Success", outputs } })
        const ended = yield* over(run.id)
        assert.strictEqual(ended.status, "succeeded")
        assert.deepStrictEqual(ended.outputs as unknown, outputs)
        // Answered once.
        assert.strictEqual(
          yield* refusal(
            templates.AnswerForm({ run: run.id, answer: { _tag: "Success", outputs } }),
          ),
          "templates.refused.notWaiting",
        )
      }),
    ),
  )

  it.live("a form's error fails its run with its words, and a page ends once read", () =>
    onReady(
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        const form = yield* show(FORM)
        yield* templates.AnswerForm({
          run: form.id,
          answer: {
            _tag: "Error",
            error: { message: "No deployment", code: "given-up", details: { by: "me" } },
          },
        })
        const failed = yield* over(form.id)
        assert.strictEqual(failed.status, "failed")
        assert.deepStrictEqual(failed.error as unknown, {
          literal: '[given-up] No deployment\n{"by":"me"}',
        })

        // Its data is what its script gives, run as its step.
        const page = yield* show(KINDS)
        const view = yield* templates.ListFormRender({ run: page.id })
        assert.isNull(view.outputs)
        assert.include(String(view.data.kinds), "gitlab.merge_request")
        yield* templates.AnswerForm({ run: page.id, answer: { _tag: "Success", outputs: {} } })
        assert.strictEqual((yield* over(page.id)).status, "succeeded")
      }),
    ),
  )

  it.live("a workflow fills a form with what a step gave, and goes on with my answer", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const templates = yield* pluginClient(TemplatesPlugin)
        const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
        const folder = join(home, "authored", "workflows")
        mkdirSync(folder, { recursive: true })
        const text = (name: string) => ({
          name,
          type: "text",
          label: { literal: name },
          description: name,
        })
        writeFileSync(
          join(folder, "deploy.json"),
          JSON.stringify({
            version: 1,
            label: "Deploy",
            steps: [
              {
                id: "parse",
                kind: "code",
                code: ["export default () => ({ where: 'review-42' })"],
                outputs: [text("where")],
              },
              {
                id: "form",
                kind: "action",
                action: `template:${FORM}`,
                inputs: { environment: "{{ parse.where }}", options: ["fixtures"] },
              },
              {
                id: "say",
                kind: "code",
                code: ["export default (input) => ({ said: input.where + input.options.join() })"],
                inputs: { where: "{{ form.environment }}", options: "{{ form.options }}" },
                outputs: [text("said")],
              },
            ],
            outputs: { said: "{{ say.said }}" },
          }),
        )
        const run = yield* launched("workflow", "deploy")
        const [form] = yield* until(core.WatchRuns({ parent: run, limit: 10 }), (all) =>
          all.some((one) => one.subject.kind === "template" && one.status === "waiting"),
        )
        const view = yield* templates.ListFormRender({ run: form?.id ?? "" })
        assert.deepStrictEqual(view.inputs as unknown, {
          environment: "review-42",
          options: ["fixtures"],
        })
        yield* templates.AnswerForm({
          run: form?.id ?? "",
          answer: {
            _tag: "Success",
            outputs: { environment: "review-43 ", options: ["tracking"] },
          },
        })
        const ended = yield* over(run)
        assert.strictEqual(ended.status, "succeeded", JSON.stringify(ended.error))
        assert.strictEqual(ended.outputs.said, "review-43 tracking")
      }),
    ),
  )

  it.live("writes a draft with me, checked by the compiler", () =>
    onReady(
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        yield* sandboxClient
        const { id, session } = yield* templates.CreateWithClaude({
          id: newDraftId(Date.now(), Math.random()),
          words: "The numbers of my week",
        })
        const events = yield* turnOf(session)
        const check = events.find(
          (event) => event._tag === "ToolResult" && event.text.includes('"compiles"'),
        )
        assert.strictEqual(check?._tag, "ToolResult")
        if (check?._tag !== "ToolResult") return
        assert.deepStrictEqual(JSON.parse(check.text), { compiles: true, code: [], problems: [] })
        const drafts = yield* until(templates.WatchDrafts(), (all) =>
          all.some((one) => one.id === id && one.title === "Numbers at a glance"),
        )
        assert.lengthOf(drafts, 1)
      }),
    ),
  )
})
