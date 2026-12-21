import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { coreClient, pluginClient, until } from "@daive/sandbox/testing"
import type { CatalogSnapshot, Reuse, RunSummary } from "@daive/sdk/contracts"
import { newDraftId, subjectKey } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { Step, WorkflowDocument } from "../src/shared/document.ts"
import { WorkflowsPlugin } from "../src/shared/plugin.ts"
import type { BenchState } from "../src/shared/rpcs.ts"
import {
  ended,
  homeOf,
  launch,
  MERGE_REQUEST,
  offered,
  onReady,
  place,
} from "./fixtures/sandbox.ts"

/**
 * The bench's tries, as its buttons launch them: a try started again from the last one
 * (`Reuse.run`) keeps what did not change, and gives the steps it keeps no new child.
 */

/** One of my agents, written in the sandbox's authored folder: the scripted Claude Code echoes it. */
const agent = (home: string, name: string, instructions: string) => {
  mkdirSync(join(home, "authored", "agents"), { recursive: true })
  writeFileSync(
    join(home, "authored", "agents", `${name}.json`),
    JSON.stringify({
      version: 1,
      name,
      label: name,
      description: `My agent ${name}.`,
      instructions,
      autonomy: "ask",
      inputs: [{ name: "focus", type: "string", label: { literal: "Focus" }, required: false }],
      bindings: [{ kind: MERGE_REQUEST.kind }],
      effects: "read",
    }),
  )
}

const action = (id: string, name: string, focus: string): Step => ({
  id,
  kind: "action",
  action: `agent:${name}`,
  inputs: { focus },
})

/** Gather, then write a note: two of my agents in a row. */
const twoSteps = (focus: string): WorkflowDocument => ({
  version: 1,
  label: "Gather, then note",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  steps: [action("gather", "gather", "all"), action("note", "note", focus)],
})

/** A note for each of three names. */
const EACH: WorkflowDocument = {
  version: 1,
  label: "A note for each",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  inputs: [
    {
      name: "names",
      type: { list: "string" },
      label: { literal: "Names" },
      default: ["a", "b", "c"],
    },
  ],
  steps: [
    {
      id: "each",
      kind: "each",
      of: "{{ input.names }}",
      steps: [action("note", "note", "{{ item }}")],
    },
  ],
}

/** The steps of the children a try launched, once it ended well. */
const childrenOf = (run: string) =>
  Effect.gen(function* () {
    const ends = yield* ended(run)
    assert.strictEqual(ends.status, "succeeded", JSON.stringify(ends.error))
    const core = yield* coreClient
    const all = yield* until(core.WatchRuns({ parent: run, limit: 50 }), () => true)
    return all
      .map((one: RunSummary) => one.subject.name)
      .slice()
      .sort()
  })

/**
 * The digest of the workflow `name` in the catalog, once it differs from `old`; `draft`: `name` is
 * a bench's draft, an action only I launch.
 */
const digestOf = (name: string, old: string | null, draft = false) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const key = draft ? `workflow:draft-${name}` : `workflow:${name}`
    const listOf = (it: CatalogSnapshot) => (draft ? it.unlisted : it.launchables)
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      listOf(it).some(
        (one) => subjectKey(one.subject) === key && one.issues.length === 0 && one.digest !== old,
      ),
    )
    return listOf(snapshot).find((one) => subjectKey(one.subject) === key)?.digest ?? ""
  })

const from = (run: string, more: Partial<Reuse> = {}): Reuse => ({
  run,
  adopt: {},
  until: null,
  items: null,
  ...more,
})

const TIMEOUT = 180_000

describe("the bench's tries", () => {
  it.live(
    "a step changed runs alone; an agent changed runs its step again; `items: 1` tries one",
    () =>
      onReady(
        Effect.gen(function* () {
          const home = yield* homeOf
          agent(home, "gather", "Gather what the merge request says about {{ focus }}.")
          agent(home, "note", "Write a note about {{ focus }}.")
          place(home, "bench", twoSteps("tests"))
          const before = yield* digestOf("bench", null)

          // One try: both steps run.
          const first = yield* launch("bench")
          assert.deepStrictEqual(yield* childrenOf(first), ["gather", "note"])

          // One step changed, a second try: the step above gets no new child.
          place(home, "bench", twoSteps("coverage"))
          const changed = yield* digestOf("bench", before)
          const second = yield* launch("bench", from(first))
          assert.deepStrictEqual(yield* childrenOf(second), ["note"])

          // The agent of « note » changes: its step runs again, « gather » is still kept.
          agent(home, "note", "Write a short note about {{ focus }}.")
          yield* digestOf("bench", changed)
          const third = yield* launch("bench", from(second))
          assert.deepStrictEqual(yield* childrenOf(third), ["note"])

          // The same again: everything is kept, nothing is launched.
          const fourth = yield* launch("bench", from(third))
          assert.deepStrictEqual(yield* childrenOf(fourth), [])

          // A try of an each on its first item only.
          place(home, "each", EACH)
          yield* offered("each")
          const each = yield* launch("each", from(fourth, { run: null, items: 1 }))
          assert.deepStrictEqual(yield* childrenOf(each), ["note"])
        }),
      ),
    TIMEOUT,
  )

  it.live(
    "a draft tried from the bench: its trace says the try, and the next one keeps what did not change",
    () =>
      onReady(
        Effect.gen(function* () {
          const home = yield* homeOf
          agent(home, "gather", "Gather what the merge request says about {{ focus }}.")
          agent(home, "note", "Write a note about {{ focus }}.")
          const workflows = yield* pluginClient(WorkflowsPlugin)
          const id = newDraftId(Date.now(), Math.random())
          yield* workflows.OpenBench({ id, from: { _tag: "Nothing" } })
          const opened = yield* until(
            workflows.WatchBench({ id }),
            (it: BenchState) => it._tag === "Bench",
          )
          if (opened._tag !== "Bench") return assert.fail("no bench")
          const written = yield* workflows.WriteBench({
            id,
            document: twoSteps("tests"),
            base: opened.entry.digest,
          })

          // « Run all »: a try of the draft, an action only I launch.
          const first = yield* launch(id, from("", { run: null, items: 1 }), true)
          assert.deepStrictEqual(yield* childrenOf(first), ["gather", "note"])
          const triedDigest = yield* digestOf(id, null, true)
          const tried = yield* until(
            workflows.WatchBench({ id }),
            (it: BenchState) =>
              it._tag === "Bench" && it.trace.run === first && it.fates.note?.fate === "kept",
          )
          if (tried._tag !== "Bench") return assert.fail("no bench")
          assert.deepStrictEqual(tried.fates, {
            gather: { fate: "kept", why: "same" },
            note: { fate: "kept", why: "same" },
          })

          // One step changed: the bench says it runs, and the try from the last gives it alone.
          yield* workflows.WriteBench({ id, document: twoSteps("coverage"), base: written.digest })
          const changed = yield* until(
            workflows.WatchBench({ id }),
            (it: BenchState) => it._tag === "Bench" && it.fates.note?.fate === "runs",
          )
          if (changed._tag !== "Bench") return assert.fail("no bench")
          assert.deepStrictEqual(changed.fates.gather, { fate: "kept", why: "same" })
          assert.deepStrictEqual(changed.fates.note, { fate: "runs", why: "changed" })
          // The bench reads the draft's file; the catalog offers it changed a moment later.
          yield* digestOf(id, triedDigest, true)
          const second = yield* launch(id, from(first, { items: 1 }), true)
          assert.deepStrictEqual(yield* childrenOf(second), ["note"])
        }),
      ),
    TIMEOUT,
  )
})
