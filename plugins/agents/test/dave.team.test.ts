import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import { Allow, type PermissionDecision, type Session } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Stream } from "effect"

// Every kind of thing of a whole project is read, on a machine that may be busy.
vi.setConfig({ testTimeout: 90_000 })

/** The team's example project: every plugin a person writes something with, but GitHub. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

const KINDS = [
  "agents.agent",
  "core.event",
  "core.schema",
  "core.variable",
  "gitlab.filter",
  "gitlab.view",
  "linear.view",
  "loops.loop",
  "mcp-tools.tool",
  "pages.page",
  "schedules.schedule",
  "scripts.script",
  "stores.store",
  "templates.template",
  "workflows.workflow",
]

interface Item {
  readonly name: string
  readonly problems: number
  readonly page: string
}

const dave = Effect.gen(function* () {
  const core = yield* coreClient
  const { session } = yield* core.OpenDave({})
  let turns = 0
  /** What `tool` answers, cut as the conversation shows it. */
  const calls = (tool: string, args: unknown, decision?: PermissionDecision, fails = false) =>
    Effect.gen(function* () {
      turns += 1
      const wanted = turns
      yield* core.SendToSession({ id: session, text: `call ${tool} ${JSON.stringify(args)}` })
      if (decision !== undefined) {
        const pendingOf = (all: ReadonlyArray<Session>) =>
          all.find((one) => one.id === session)?.pending[0]
        const all = yield* until(core.WatchSessions(), (now) => pendingOf(now) !== undefined)
        yield* core.AnswerPermission({
          id: session,
          requestId: pendingOf(all)?.id ?? "",
          decision,
        })
      }
      let finished = 0
      const entries = yield* core.WatchSession({ id: session }).pipe(
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === wanted),
        Stream.runCollect,
      )
      const result = [...entries]
        .flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))
        .at(-1)
      if (result === undefined) return yield* Effect.die("no tool result")
      assert.strictEqual(result.isError, fails, `${tool} ${JSON.stringify(args)}: ${result.text}`)
      return result.text
    })
  return { calls }
})

describe("Dave in a whole project", () => {
  it.live("knows every kind of thing I make, reads mine, and saves and deletes a view", () =>
    Effect.gen(function* () {
      const { calls } = yield* dave
      const itemsOf = (kind: string) =>
        Effect.map(calls("core_dave_list", { kind }), (text): ReadonlyArray<Item> => {
          const { made } = JSON.parse(text)
          return made[0].items
        })
      // Another kind than those: its plugin gives none to Dave.
      const { failure } = yield* calls("core_dave_guide", { kind: "nope" }, undefined, true).pipe(
        Effect.map((text) => ({ failure: text })),
      )
      assert.deepStrictEqual(/are: (.*)\./.exec(failure)?.[1]?.split(", ").toSorted(), KINDS)
      for (const kind of KINDS) {
        const guide = yield* calls("core_dave_guide", { kind })
        assert.isAbove(guide.length, 400, kind)
        assert.notInclude(guide, "undefined", kind)
        yield* itemsOf(kind)
      }
      for (const kind of ["agents.agent", "scripts.script", "templates.template", "pages.page"]) {
        const [first] = (yield* itemsOf(kind)).filter((one) => one.problems === 0)
        assert.isDefined(first, kind)
        const checked = JSON.parse(yield* calls("core_dave_check", { kind, name: first?.name }))
        assert.deepStrictEqual(checked.problems, [], kind)
        assert.strictEqual(checked.page, first?.page)
      }

      assert.include(yield* calls("core_dave_targets", {}), "gitlab.merge_request")

      const document = { name: "Drafts of mine", filter: "draft author:@me" }
      const { saved } = JSON.parse(
        yield* calls("core_dave_save", { kind: "gitlab.view", document }),
      )
      const viewNames = Effect.map(itemsOf("gitlab.view"), (all) => all.map((one) => one.name))
      assert.include(yield* viewNames, saved)
      yield* calls("core_dave_remove", { kind: "gitlab.view", name: saved }, new Allow())
      assert.notInclude(yield* viewNames, saved)
    }).pipe(
      Effect.provide(SandboxTestApp({ project: TEAM, seed: "ready" })),
      Effect.scoped,
      Effect.provide(NodeServices.layer),
    ),
  )
})
