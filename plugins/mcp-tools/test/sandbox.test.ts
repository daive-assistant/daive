import { join } from "node:path"
import { coreClient, sandboxClient, until } from "@daive/sandbox/testing"
import { Allow, Deny, type Run } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { LIST_TARGETS, MERGE_REQUEST, READY_FOR_REVIEW, SUMMARIZE } from "../src/sandbox/index.ts"
import { modelViewOf } from "../src/shared/index.ts"
import {
  answer,
  answered,
  askedBy,
  callTool,
  givenTo,
  onSandbox,
  openSession,
  runsOf,
  runWhen,
  toolsWhen,
  toolWhen,
} from "./fixtures/app.ts"

// The real app and real child processes: slower than the default under load.
vi.setConfig({ testTimeout: 120_000 })

const say = (id: string, text: string) =>
  Effect.flatMap(coreClient, (core) => core.SendToSession({ id, text }))

/** The tools of the seed, read with their scripts, approved. */
const seeded = toolsWhen(
  (state) => state.tools.length === 3 && state.tools.every((one) => one.script?.approved === true),
)

/** The folder of my scripts in the sandbox. */
const scriptFile = (name: string) =>
  Effect.map(
    Effect.flatMap(sandboxClient, (sandbox) => sandbox.ListSandboxInfo()),
    ({ home }) => join(home, "authored", "scripts", name, "script.ts"),
  )

describe("MCP Tools in the sandbox", () => {
  it.live("lists two tools I accepted, and one a pull brought that no session has", () =>
    onSandbox(
      Effect.gen(function* () {
        const { tools } = yield* seeded
        assert.deepStrictEqual(
          tools.map((one) => [one.name, one.standing, one.issues.length]),
          [
            [LIST_TARGETS, "accepted", 0],
            [READY_FOR_REVIEW, "accepted", 0],
            [SUMMARIZE, "new", 0],
          ],
        )
      }),
    ),
  )

  it.live("a tool that only reads runs its script without a card, as a run of the session", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        const id = yield* openSession
        yield* say(id, "/conversation what-can-daive-do")
        const { isError, text } = yield* answered(id)
        assert.isFalse(isError, text)
        const read = JSON.parse(text)
        assert.strictEqual(read.status, "succeeded")
        assert.include(read.outputs.kinds, "gitlab.merge_request")
        const [run] = yield* runsOf(id)
        assert.deepInclude(run?.subject, { kind: "script", name: "list-targets" })
        assert.isTrue(
          run?.launchedBy._tag === "Session" && run.launchedBy.tool === `mcp-tools.${LIST_TARGETS}`,
        )
      }),
    ),
  )

  it.live("what the page shows of a tool is what Claude Code is given", () =>
    onSandbox(
      Effect.gen(function* () {
        const { tools } = yield* seeded
        const id = yield* openSession
        yield* say(id, "/conversation what-can-daive-do")
        yield* answered(id)
        const given = yield* givenTo(id)
        for (const tool of tools) {
          const real = given.get(`mcp_tools_${tool.name}`)
          if (tool.standing !== "accepted" || tool.document === null) {
            assert.isUndefined(real, tool.name)
            continue
          }
          const shown = modelViewOf(tool.name, tool.document, tool.parameters)
          assert.strictEqual(shown.name, `mcp__daive__mcp_tools_${tool.name}`)
          assert.deepStrictEqual(
            { description: shown.description, schema: shown.input_schema },
            real as never,
          )
        }
      }),
    ),
  )

  it.live("a tool that acts outside asks me at every call; my no runs nothing", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        const sandbox = yield* sandboxClient
        const id = yield* openSession
        yield* say(id, "/conversation ask-for-review")
        const denied = yield* askedBy(id)
        yield* answer(id, denied.id, new Deny({ reason: "" }))
        assert.isTrue((yield* answered(id)).isError)
        assert.deepStrictEqual(yield* runsOf(id), [])
        assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])

        yield* callTool(id, READY_FOR_REVIEW, { target: MERGE_REQUEST })
        const asked = yield* askedBy(id)
        // Never "always": a write asks at every call.
        yield* answer(id, asked.id, new Allow({ always: false }))
        const { isError, text } = yield* answered(id, 2)
        assert.isFalse(isError, text)
        const [run] = yield* runsOf(id)
        assert.strictEqual(run?.status, "succeeded")
        assert.deepStrictEqual(
          (yield* sandbox.ListFakeWrites({ plugin: "gitlab" })).length,
          2,
          "the label and the comment",
        )
      }),
    ),
  )

  it.live("a target that is none, or of another kind, runs nothing and says why", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        const id = yield* openSession
        yield* callTool(id, READY_FOR_REVIEW, { target: "nothing-like-this" })
        const asked = yield* askedBy(id)
        yield* answer(id, asked.id, new Allow({ always: false }))
        const { isError, text } = yield* answered(id)
        assert.isTrue(isError)
        assert.include(text, "nothing-like-this")
        assert.deepStrictEqual(yield* runsOf(id), [])
      }),
    ),
  )

  it.live("a script changed since I approved it waits for my yes, which approves it", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        const fs = yield* FileSystem.FileSystem
        const file = yield* scriptFile("list-targets")
        yield* fs.writeFileString(file, `// Changed.\n${yield* fs.readFileString(file)}`)
        yield* toolWhen(LIST_TARGETS, (one) => one.script?.approved === false)

        const id = yield* openSession
        yield* callTool(id, LIST_TARGETS)
        // The run's own card, of what changed: the tool has none, since it only reads.
        const core = yield* coreClient
        const cardOf = (run: Pick<Run, "waits">) =>
          run.waits.find((wait) => wait._tag === "Confirm")
        const asking = (yield* until(core.WatchRuns({ limit: 50 }), (runs) =>
          runs.some((run) => cardOf(run) !== undefined),
        )).find((run) => cardOf(run) !== undefined)
        yield* core.AnswerWait({
          run: asking?.id ?? "",
          wait: (asking === undefined ? undefined : cardOf(asking))?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        assert.isFalse((yield* answered(id)).isError)
        const [run] = yield* runsOf(id)
        yield* runWhen(run?.id ?? "", (one) => one.status === "succeeded")
        yield* toolWhen(LIST_TARGETS, (one) => one.script?.approved === true)
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("a script that changes while its card waits runs nothing", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        const fs = yield* FileSystem.FileSystem
        const file = yield* scriptFile("ready-for-review")
        const id = yield* openSession
        yield* callTool(id, READY_FOR_REVIEW, { target: MERGE_REQUEST })
        const asked = yield* askedBy(id)
        yield* fs.writeFileString(file, `// Changed.\n${yield* fs.readFileString(file)}`)
        yield* toolWhen(READY_FOR_REVIEW, (one) => one.script?.approved === false)
        yield* answer(id, asked.id, new Allow({ always: false }))
        const { isError, text } = yield* answered(id)
        assert.isTrue(isError)
        assert.include(text, "changed")
        assert.deepStrictEqual(yield* runsOf(id), [])
        const sandbox = yield* sandboxClient
        assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )
})
