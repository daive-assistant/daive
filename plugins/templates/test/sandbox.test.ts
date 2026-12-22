import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { newDraftId } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { BOARD, BROKEN, FOUND, KINDS, REPORT, SHOW_TEMPLATE } from "../src/sandbox/index.ts"
import { TemplatesPlugin } from "../src/shared/index.ts"

/** The team's example project, which lists Templates and Scripts. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: TEAM, seed: "ready" })),
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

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
        const all = yield* until(templates.WatchTemplates(), (list) => list.length === 4)
        assert.deepStrictEqual(
          all.map((one) => [one.name, one.issues.length]).toSorted(),
          [BOARD, KINDS, BROKEN, REPORT].map((name) => [name, 0]).toSorted(),
        )
        for (const name of [BOARD, KINDS, REPORT]) {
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
