import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp, until } from "@daive/sandbox/testing"
import { isEnded, NO_CHOICES, type PageReading, plan } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"
import { ScriptsPlugin } from "../src/shared/plugin.ts"
import type { ScriptFile } from "../src/shared/script.ts"

// The real app, real processes of Node: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const FILE: ScriptFile = {
  version: 1,
  title: "Why",
  description: "Says why a page launched it.",
  inputs: [],
  outputs: [{ name: "why", type: "text", label: { literal: "Why" }, description: "Why it runs." }],
  bindings: [],
  placement: { _tag: "NoWorkspace" },
  effects: "read",
}

const CODE = `import { pageRun } from "daive:core"

export default async function (_input, daive) {
  return { why: JSON.stringify([pageRun, daive.pageRun]) }
}
`

/** What the script « why » says of a launch with `reading`, as the page's web side sends it. */
const saidFor = (reading: PageReading | null) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const snapshot = yield* until(core.WatchCatalog(), (all) =>
      all.launchables.some((one) => one.subject.name === "why" && one.issues.length === 0),
    )
    const launchable = snapshot.launchables.find((one) => one.subject.name === "why")
    if (launchable === undefined) return yield* Effect.die("not launchable")
    const planned = plan({
      launchable,
      targets: [],
      kinds: snapshot.targetKinds,
      workspaces: [],
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const request = reading === null ? planned.request : { ...planned.request, reading }
    const { run } = yield* core.Launch({ request })
    const ended = yield* until(core.WatchRun({ id: run.id }), (one) => isEnded(one.status))
    assert.strictEqual(ended.status, "succeeded", JSON.stringify(ended.error))
    return JSON.parse(String(ended.outputs.why))
  })

describe("pageRun of daive:core", () => {
  it.live("says why a page launched the script, and nothing of any other launch", () =>
    Effect.gen(function* () {
      const scripts = yield* pluginClient(ScriptsPlugin)
      const save = { previous: null, name: "why", file: FILE, code: CODE, base: null, force: false }
      yield* scripts.SaveScript(save)
      const readings = [
        { reason: "open", force: false },
        { reason: "refresh", force: false },
        { reason: "refresh", force: true },
        null,
      ] as const
      for (const reading of readings) {
        assert.deepStrictEqual(yield* saidFor(reading), [reading, reading])
      }
    }).pipe(
      Effect.provide(TestApp({ plugins: [PLUGIN] })),
      Effect.scoped,
      Effect.provide(NodeServices.layer),
    ),
  )
})
