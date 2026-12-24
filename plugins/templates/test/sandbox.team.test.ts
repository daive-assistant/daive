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
import {
  BOARD,
  BROKEN,
  DESCRIPTION,
  FORM,
  FOUND,
  KINDS,
  REPORT,
  SHOW_TEMPLATE,
} from "../src/sandbox/index.ts"
import { TemplatesPlugin } from "../src/shared/index.ts"
import { markdownFiles, refusal, writeTree } from "./fixtures.ts"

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
        // Those of this plugin's seed: Pages writes one as mine too.
        const seeds = [BOARD, FORM, KINDS, BROKEN, REPORT, DESCRIPTION]
        const all = yield* until(templates.WatchTemplates(), (list) =>
          seeds.every((name) => list.some((one) => one.name === name)),
        )
        assert.deepStrictEqual(
          all
            .flatMap((one) => (seeds.includes(one.name) ? [[one.name, one.issues.length]] : []))
            .toSorted(),
          seeds.map((name) => [name, 0]).toSorted(),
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

  it.live("shows three in a conversation, one with what a script gives, one a text", () =>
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
        assert.lengthOf(views, 3)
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
        assert.deepStrictEqual(shown[2]?.content as unknown, {
          _tag: "Markdown",
          text: [
            "## What changes",
            "",
            "The total converts each amount before it adds them.",
            "",
            "## Review app",
            "",
            "There is none for this branch.",
            "",
            "### Features",
            "",
            "- [x] Two currencies",
            "- [ ] Three currencies",
            "",
          ].join("\n"),
        })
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

  it.live(
    "a Markdown template gives its text at once: alone, in a workflow and from a script",
    () =>
      onReady(
        Effect.gen(function* () {
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          const authored = join(home, "authored")
          const file = (value: unknown) => JSON.stringify({ version: 1, ...(value as object) })
          const output = (name: string) => ({
            name,
            type: "text",
            label: { literal: name },
            description: name,
          })
          const script = { description: "Of a test.", inputs: [], bindings: [], effects: "read" }
          writeTree(join(authored, "scripts"), {
            // It launches the template and reads its text.
            "describe/script.json": file({ ...script, outputs: [output("said")] }),
            "describe/script.ts": [
              'import { actions, runs } from "daive:core"',
              "export default async () => {",
              `  const run = await actions.launch({ kind: "template", name: "${DESCRIPTION}" }, { inputs: { summary: "From a script" } })`,
              "  const ended = await runs.wait(run.id)",
              "  return { said: String(ended.outputs.markdown) }",
              "}",
              "",
            ].join("\n"),
            // It gives what others wrote.
            "titles/script.json": file({ ...script, outputs: [output("title")] }),
            "titles/script.ts": [
              'import { targets } from "daive:core"',
              'export default async () => ({ title: (await targets.get("team/api!42"))?.title ?? "" })',
              "",
            ].join("\n"),
          })
          writeTree(
            join(authored, "templates", "titled"),
            markdownFiles("> {{ data.title }}{{ inputs.title }}\n", { data: { script: "titles" } }),
          )
          writeTree(
            join(authored, "templates", "twice"),
            markdownFiles("{{ inputs.title }}{{ inputs.title }}"),
          )
          writeTree(join(authored, "workflows"), {
            "describe.json": file({
              label: "Describe",
              steps: [
                {
                  id: "parse",
                  kind: "code",
                  code: [
                    "export default () => ({ list: [{ name: 'Demo', checked: true }, { name: 'New', checked: false }] })",
                  ],
                  outputs: [
                    {
                      ...output("list"),
                      type: { list: { record: { name: "string", checked: "boolean" } } },
                    },
                  ],
                },
                {
                  id: "text",
                  kind: "action",
                  action: `template:${DESCRIPTION}`,
                  inputs: { summary: "From a workflow", features: "{{ parse.list }}" },
                },
                {
                  id: "say",
                  kind: "code",
                  code: ["export default (input) => ({ said: input.text.toUpperCase() })"],
                  inputs: { text: "{{ text.markdown }}" },
                  outputs: [output("said")],
                },
              ],
              outputs: { said: "{{ say.said }}" },
            }),
          })

          const gives = (kind: string, name: string, inputs: Run["request"]["inputs"] = {}) =>
            Effect.gen(function* () {
              const run = yield* over(yield* launched(kind, name, inputs))
              assert.strictEqual(run.status, "succeeded", JSON.stringify(run.error))
              return run
            })
          const alone = yield* gives("template", DESCRIPTION, { summary: "Alone" })
          assert.include(alone.outputs.markdown, "## What changes\n\nAlone\n")
          assert.isFalse(alone.readOutside)
          assert.lengthOf(alone.waits, 0)
          assert.deepStrictEqual(alone.outputForm?.form, { form: "fields" })

          const workflow = yield* gives("workflow", "describe")
          assert.include(workflow.outputs.said, "FROM A WORKFLOW")
          assert.include(workflow.outputs.said, "- [X] DEMO\n- [ ] NEW\n")

          const fromScript = yield* gives("script", "describe")
          assert.include(fromScript.outputs.said, "From a script")

          // What its script read outside is outside in its text too, for what comes next.
          const titled = yield* gives("template", "titled", { title: "!" })
          assert.isTrue(titled.readOutside)
          assert.match(String(titled.outputs.markdown), /^> .+!\n$/)

          // Too long, it fails and says why: its text is never cut.
          const long = yield* over(
            yield* launched("template", "twice", { title: "x".repeat(60_000) }),
          )
          assert.strictEqual(long.status, "failed")
          assert.include(JSON.stringify(long.error), "templates.markdown.tooLong")
        }),
      ),
  )

  it.live("writes a text with me, checked without a compiler", () =>
    onReady(
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        const { id, session } = yield* templates.CreateWithClaude({
          id: newDraftId(Date.now(), Math.random()),
          words: "The description of a merge request",
          markdown: true,
        })
        const events = yield* turnOf(session)
        const checks = events.flatMap((event) =>
          event._tag === "ToolResult" && event.text.includes('"problems"') ? [event.text] : [],
        )
        assert.deepStrictEqual(
          checks.map((one) => JSON.parse(one)),
          [{ problems: [] }],
        )
        const source = yield* until(
          templates.WatchSource({ subject: { draft: id } }),
          (state) => state._tag === "Source",
        )
        assert.include(
          source._tag === "Source" ? source.files.map((one) => one.path) : [],
          "src/index.md",
        )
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
          markdown: false,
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
