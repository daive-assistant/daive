import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { pluginClient, TestApp } from "@daive/sandbox/testing"
import { newDraftId } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Option, Stream } from "effect"
import { printDocument, type WorkflowDocument } from "../src/shared/document.ts"
import { WorkflowsPlugin } from "../src/shared/plugin.ts"
import type { BenchState } from "../src/shared/rpcs.ts"

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

/** The first value of `stream` that `ok` accepts, within 10 seconds. */
const first = <A, E, R>(stream: Stream.Stream<A, E, R>, ok: (value: A) => boolean = () => true) =>
  stream.pipe(
    Stream.filter(ok),
    Stream.runHead,
    Effect.timeout("10 seconds"),
    Effect.map(Option.getOrThrow),
  )

const ASK: WorkflowDocument = {
  version: 1,
  label: "Ask, then ask",
  steps: [
    { id: "first", kind: "ask", question: "First?" },
    { id: "second", kind: "ask", question: "Second?" },
  ],
}

/** `body` on the real app with this plugin alone, on a home of its own. */
const onApp = <A, E, R>(body: (home: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "W-" }))
    const home = `${root}/home`
    return yield* body(home).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const draftsOf = (home: string) => {
  try {
    return readdirSync(join(home, "data", "workflows", "drafts")).filter(
      (one) => !one.startsWith("."),
    )
  } catch {
    return []
  }
}

const isBench = (state: BenchState) => state._tag === "Bench"

describe("the bench's one door", () => {
  it.live("asked twice for one id, it makes one draft; a workflow's bench is found again", () =>
    onApp((home) =>
      Effect.gen(function* () {
        const workflows = yield* pluginClient(WorkflowsPlugin)
        yield* first(workflows.WatchWorkflows())
        assert.deepStrictEqual(draftsOf(home), [])

        // « New », my first change: asked twice (an answer that never came back), one draft.
        const id = newDraftId(Date.now(), Math.random())
        const [a, b] = yield* Effect.all(
          [
            workflows.OpenBench({ id, from: { _tag: "Nothing" } }),
            workflows.OpenBench({ id, from: { _tag: "Nothing" } }),
          ],
          { concurrency: "unbounded" },
        )
        assert.strictEqual(a.id, id)
        assert.strictEqual(b.id, id)
        assert.deepStrictEqual(draftsOf(home), [id])

        // What I type is written there, against what the page read.
        const opened = yield* first(workflows.WatchBench({ id }), isBench)
        if (opened._tag !== "Bench") return assert.fail("no bench")
        assert.strictEqual(opened.of, null)
        assert.deepStrictEqual(opened.entry.document?.steps, [])
        const written = yield* workflows.WriteBench({
          id,
          document: ASK,
          base: opened.entry.digest,
        })
        assert.deepStrictEqual(written.issues, [])
        const file = join(home, "data", "workflows", "drafts", id, "workflow.json")
        assert.strictEqual(readFileSync(file, "utf8"), printDocument(ASK))
        // A write against what the file no longer says is refused.
        const stale = yield* Effect.exit(
          workflows.WriteBench({ id, document: ASK, base: opened.entry.digest }),
        )
        assert.isTrue(stale._tag === "Failure")
        const now = yield* first(
          workflows.WatchBench({ id }),
          (state) => state._tag === "Bench" && state.entry.digest === written.digest,
        )
        if (now._tag !== "Bench") return assert.fail("no bench")
        // Nothing tried yet: every step will run, because it never did.
        assert.deepStrictEqual(now.fates, {
          first: { fate: "runs", why: "never" },
          second: { fate: "runs", why: "never" },
        })

        // Kept: the draft goes, the workflow is a file of the project, in `printDocument`'s bytes.
        const kept = yield* workflows.KeepBench({
          id,
          name: "ask-twice",
          label: "Ask twice",
          ask: [],
        })
        assert.strictEqual(kept.name, "ask-twice")
        const saved = join(home, "authored", "workflows", "ask-twice.json")
        assert.strictEqual(
          readFileSync(saved, "utf8"),
          printDocument({ ...ASK, label: "Ask twice" }),
        )
        const gone = yield* first(workflows.WatchBench({ id }), (state) => state._tag === "Gone")
        assert.deepStrictEqual(gone, { _tag: "Gone", savedAs: "ask-twice" })
        assert.deepStrictEqual(draftsOf(home), [])

        // Opening the workflow makes its bench; opening it again gives the same one.
        yield* first(workflows.WatchWorkflows(), (all) =>
          all.some((one) => one.name === "ask-twice"),
        )
        const other = newDraftId(Date.now(), Math.random())
        const edit = yield* workflows.OpenBench({
          id: other,
          from: { _tag: "Workflow", name: "ask-twice" },
        })
        assert.strictEqual(edit.id, other)
        const again = yield* workflows.OpenBench({
          id: newDraftId(Date.now() + 1, Math.random()),
          from: { _tag: "Workflow", name: "ask-twice" },
        })
        assert.strictEqual(again.id, other)
        assert.deepStrictEqual(draftsOf(home), [other])
        const listed = yield* first(workflows.WatchWorkflows(), (all) =>
          all.some((one) => one.name === "ask-twice" && one.draft === other),
        )
        assert.strictEqual(listed.find((one) => one.name === "ask-twice")?.draft, other)
        const editing = yield* first(workflows.WatchBench({ id: other }), isBench)
        assert.strictEqual(editing._tag === "Bench" ? editing.of : null, "ask-twice")

        // Thrown away: nothing is left of it.
        yield* workflows.DiscardBench({ id: other })
        assert.deepStrictEqual(draftsOf(home), [])
      }),
    ),
  )

  it.live("refuses a name that is taken, and a workflow that does not read", () =>
    onApp((home) =>
      Effect.gen(function* () {
        const workflows = yield* pluginClient(WorkflowsPlugin)
        mkdirSync(join(home, "authored", "workflows"), { recursive: true })
        writeFileSync(join(home, "authored", "workflows", "taken.json"), printDocument(ASK))
        writeFileSync(join(home, "authored", "workflows", "broken.json"), "{")
        yield* first(workflows.WatchWorkflows(), (all) => all.length === 2)
        const broken = yield* Effect.exit(
          workflows.OpenBench({
            id: newDraftId(Date.now(), Math.random()),
            from: { _tag: "Workflow", name: "broken" },
          }),
        )
        assert.isTrue(broken._tag === "Failure")
        const id = newDraftId(Date.now(), Math.random())
        yield* workflows.OpenBench({ id, from: { _tag: "Copy", name: "taken" } })
        const taken = yield* Effect.exit(
          workflows.KeepBench({ id, name: "taken", label: "Taken", ask: [] }),
        )
        assert.isTrue(taken._tag === "Failure")
        const named = yield* Effect.exit(
          workflows.KeepBench({ id, name: "draft-x", label: "Taken", ask: [] }),
        )
        assert.isTrue(named._tag === "Failure")
        assert.deepStrictEqual(draftsOf(home), [id])
      }),
    ),
  )
})
