import { ScriptsPlugin } from "@daive/plugin-scripts/shared"
import { pluginClient, sandboxClient } from "@daive/sandbox/testing"
import { Allow } from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"
import { MERGE_REQUEST } from "../src/sandbox/index.ts"
import { ToolsPlugin } from "../src/shared/index.ts"
import {
  EXAMPLES,
  READ_ISSUE,
  RUN_COMMAND,
  SUBMIT_FINDING,
  type ToolExample,
} from "../src/web/model/examples.ts"
import {
  answer,
  answered,
  askedBy,
  callTool,
  onSandbox,
  openSession,
  toolsWhen,
} from "./fixtures/app.ts"

vi.setConfig({ testTimeout: 120_000 })

/** What `Save the script and promote it` does, then the tool given to every session. */
const use = (example: ToolExample) =>
  Effect.gen(function* () {
    const scripts = yield* pluginClient(ScriptsPlugin)
    const tools = yield* pluginClient(ToolsPlugin)
    yield* scripts.SaveScript({
      previous: null,
      name: example.id,
      file: example.file,
      // A sandbox has node and git, never npm: the list of commands is changed as I would.
      code: example.code.replace('["npm", "test"]', '["node", "-p", "process.cwd()"]'),
      base: null,
      force: false,
    })
    // At once, as the page does: the tool finds the script that was just saved.
    const saved = yield* tools.SaveTool({
      previous: null,
      name: example.id.replaceAll("-", "_"),
      document: { ...example.tool, script: example.id, everywhere: true },
      base: null,
    })
    assert.deepStrictEqual(saved.issues, [], example.id)
    assert.strictEqual(saved.standing, "accepted")
    assert.isTrue(saved.script?.approved)
    return saved.name
  })

describe("the examples", () => {
  it.live("save, promote, and answer Claude", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* toolsWhen((state) => state.tools.length === 3)
        const sandbox = yield* sandboxClient
        const names = yield* Effect.forEach(EXAMPLES, use)
        assert.deepStrictEqual(names, ["run_command", "read_issue", "submit_finding"])
        const id = yield* openSession

        // In the session's folder, one of the commands its code allows.
        yield* callTool(id, "run_command", { command: "test" })
        const ran = yield* answered(id)
        assert.isFalse(ran.isError, ran.text)
        assert.match(ran.text, /repos\/api/)

        yield* callTool(id, "read_issue", { target: "ENG-41" })
        const read = yield* answered(id, 2)
        assert.isFalse(read.isError, read.text)
        assert.include(read.text, "title")

        // Its script declares the comment it posts: my yes to the call is the only card.
        yield* callTool(id, "submit_finding", {
          target: MERGE_REQUEST,
          severity: "minor",
          finding: "The redirect is not tested.",
        })
        const asked = yield* askedBy(id)
        yield* answer(id, asked.id, new Allow({ always: false }))
        const posted = yield* answered(id, 3)
        assert.isFalse(posted.isError, posted.text)
        const writes = yield* sandbox.ListFakeWrites({ plugin: "gitlab" })
        assert.strictEqual(writes.length, 1)
        assert.include(JSON.stringify(writes[0]?.body), "The redirect is not tested.")
      }),
    ),
  )

  it("name what they need as text, and each a different script", () => {
    assert.isNull(RUN_COMMAND.needs)
    assert.strictEqual(READ_ISSUE.needs?.plugin, "linear")
    assert.strictEqual(SUBMIT_FINDING.needs?.plugin, "gitlab")
  })
})
