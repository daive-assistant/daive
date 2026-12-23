import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { coreClient, until } from "@daive/sandbox/testing"
import type { Run, RunSummary, SessionEntry } from "@daive/sdk/contracts"
import { subjectKey } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { GRILL_ACTION } from "../src/sandbox/index.ts"
import type { WorkflowDocument } from "../src/shared/document.ts"
import {
  answer,
  ended,
  homeOf,
  launch,
  MERGE_REQUEST,
  onReady,
  place,
  question,
} from "./fixtures/sandbox.ts"

/**
 * An agent, then its revisions: each comment of mine is a message in the session it opened, played
 * by the scripted Claude Code, which gives another version of its output per message.
 */

const AGENT = {
  version: 1,
  name: "grill-specification",
  label: "Grill",
  description: "Writes a specification.",
  instructions: "Write the specification.",
  autonomy: "ask",
  inputs: [],
  outputs: [
    {
      name: "specification",
      type: "string",
      label: { literal: "Specification" },
      description: "The specification.",
    },
  ],
  bindings: [{ kind: MERGE_REQUEST.kind }],
  effects: "read",
}

const revisions = (message: string): WorkflowDocument => ({
  version: 1,
  label: "Specify",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  steps: [
    { id: "grill", kind: "action", action: GRILL_ACTION },
    {
      id: "revisions",
      kind: "repeat",
      until: "review.choice:fine",
      upTo: 5,
      steps: [
        {
          id: "review",
          kind: "ask",
          question: "{{ grill.specification }}",
          choices: [
            { name: "fine", label: "Nothing to say" },
            { name: "comments", label: "Comments" },
          ],
        },
        {
          id: "commented",
          kind: "if",
          cases: [
            {
              when: "review.choice:comments",
              steps: [
                { id: "revise", kind: "action", action: GRILL_ACTION, session: "grill", message },
              ],
            },
          ],
        },
      ],
    },
  ],
  outputs: { specification: "{{ grill.specification }}" },
})

/** The runs `run` launched, the oldest first, whole. */
const childrenOf = (run: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchRuns({ parent: run, limit: 50 }), () => true)
    const whole = yield* Effect.forEach(all, (one: RunSummary) =>
      until(core.WatchRun({ id: one.id }), () => true),
    )
    return whole.toSorted((a: Run, b: Run) => a.createdAt - b.createdAt)
  })

/** The messages of the session `id`, once it holds `count` of them. */
const messagesOf = (id: string, count: number) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const entries = yield* core.WatchSession({ id }).pipe(
      Stream.filter((entry: SessionEntry) => entry.event._tag === "UserMessage"),
      Stream.take(count),
      Stream.runCollect,
      Effect.timeout("20 seconds"),
    )
    return [...entries].flatMap(({ event }) => (event._tag === "UserMessage" ? [event.text] : []))
  })

const costOf = (runs: ReadonlyArray<Run>) =>
  runs.reduce((sum, one) => sum + (one.usage?.costUsd ?? 0), 0)

describe("a workflow that goes on in the session of its agent", () => {
  it.live(
    "sends my comments to it, reads its last version at each turn, and does so again in a try",
    () =>
      onReady(
        Effect.gen(function* () {
          const home = yield* homeOf
          mkdirSync(join(home, "authored", "agents"), { recursive: true })
          writeFileSync(
            join(home, "authored", "agents", "grill-specification.json"),
            JSON.stringify(AGENT),
          )
          place(home, "specify", revisions("Turn {{ turn }}, on: {{ grill.specification }}"))
          const run = yield* launch("specify")

          const shown: Array<string> = []
          let messages: ReadonlyArray<string> = []
          for (const [turn, choice] of [
            [1, "comments"],
            [2, "comments"],
            [3, "fine"],
          ] as const) {
            const { form } = yield* question(run, `revisions[${turn}].review`)
            shown.push("literal" in form.title ? form.title.literal : "")
            // Read while the workflow runs: once it is over for good, its steps' sessions close.
            if (choice === "fine") {
              const [first] = yield* childrenOf(run)
              messages = yield* messagesOf(first?.sessions[0] ?? "", 3)
            }
            yield* answer(run, `revisions[${turn}].review`, choice)
          }
          assert.deepStrictEqual(shown, ["First version", "Second version", "Third version"])
          const end = yield* ended(run)
          assert.strictEqual(end.status, "succeeded", JSON.stringify(end.error))
          assert.deepStrictEqual(end.outputs, { specification: "Third version" })

          const children = yield* childrenOf(run)
          const [grill, ...revised] = children
          if (grill === undefined) return yield* Effect.die("the agent was not launched")
          const [session = ""] = grill.sessions
          assert.notStrictEqual(session, "")
          // One session for the three, in the same folder, on the same merge request.
          assert.deepStrictEqual(
            children.map((one) => [one.sessions, one.placement.path, one.targets]),
            children.map(() => [[session], grill.placement.path, grill.targets]),
          )
          assert.deepStrictEqual(
            revised.map((one) => one.continues),
            [
              { run: grill.id, session, message: "Turn 1, on: First version" },
              { run: grill.id, session, message: "Turn 2, on: Second version" },
            ],
          )
          assert.include(messages[0], "Write the specification.")
          assert.deepStrictEqual(messages.slice(1), [
            "Turn 1, on: First version",
            "Turn 2, on: Second version",
          ])
          // Each run counts what it cost itself, and the workflow all of them.
          for (const one of children) assert.isAbove(one.usage?.costUsd ?? 0, 0)
          assert.approximately(costOf(revised), 2 * costOf(children.slice(0, 1)), 1e-9)
          assert.approximately(end.usage?.costUsd ?? 0, costOf(children), 1e-9)

          // Tried again from there with another message: the agent and my first answer are kept,
          // and the message goes to the session of that try, which ended and was closed since.
          place(home, "specify", revisions("Otherwise: {{ grill.specification }}"))
          yield* Effect.sleep("500 millis")
          const again = yield* launch("specify", { run, adopt: {}, until: "revise", items: null })
          yield* question(again, "revisions[2].review")
          yield* answer(again, "revisions[2].review", "fine")
          const second = yield* ended(again)
          assert.strictEqual(second.status, "succeeded", JSON.stringify(second.error))
          const tried = yield* childrenOf(again)
          assert.deepStrictEqual(
            tried.map((one) => [subjectKey(one.subject), one.sessions, one.continues?.message]),
            [[GRILL_ACTION, [session], "Otherwise: First version"]],
          )
        }),
      ),
    90_000,
  )
})
