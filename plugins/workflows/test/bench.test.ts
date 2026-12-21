import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { coreClient, until } from "@daive/sandbox/testing"
import type { CatalogSnapshot, Reuse, RunSummary } from "@daive/sdk/contracts"
import { subjectKey } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { Step, WorkflowDocument } from "../src/shared/document.ts"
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

/** The digest of the workflow `name` in the catalog, once it differs from `old`. */
const digestOf = (name: string, old: string | null) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some(
        (one) =>
          subjectKey(one.subject) === `workflow:${name}` &&
          one.issues.length === 0 &&
          one.digest !== old,
      ),
    )
    return (
      snapshot.launchables.find((one) => subjectKey(one.subject) === `workflow:${name}`)?.digest ??
      ""
    )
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
})
