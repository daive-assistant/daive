import { Allow, Answer, Deny, type PermissionDecision } from "@daive/sdk/contracts"
import type { ScriptedConversation } from "@daive/sdk/sandbox"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Scope } from "effect"
import {
  asks,
  editAndTest,
  longTurn,
} from "../../../../src/server/sessions/adapters/scripted/conversations/index.ts"
import {
  type AskSpec,
  type EngineHost,
  type Played,
  playTurn,
  stepsOf,
} from "../../../../src/server/sessions/adapters/scripted/engine.ts"
import { LiveTasks } from "../../../../src/server/sessions/adapters/scripted/tasks.ts"

/** Plays turn `turn` of `conversation`, answering its asks from `decisions`, with drafts. */
const play = (
  conversation: ScriptedConversation,
  turn: number,
  options: { readonly decisions?: ReadonlyArray<PermissionDecision> } = {},
) =>
  Effect.gen(function* () {
    const played: Array<Played> = []
    const asked: Array<AskSpec> = []
    const decisions = [...(options.decisions ?? [])]
    let ids = 0
    let taskIds = 0
    const host: EngineHost = {
      pause: Effect.void,
      draftPause: Effect.void,
      emit: (one) => Effect.sync(() => void played.push(one)),
      ask: (ask) =>
        Effect.sync(() => {
          asked.push(ask)
          return decisions.shift() ?? new Allow()
        }),
      // No gate: a call of `Agent` runs as Claude wrote it.
      gateAgent: (call) => Effect.succeed({ _tag: "Run", input: call.input }),
      callDaive: () => Effect.succeed({ isError: false, text: "" }),
      writeFile: () => Effect.succeed({ isError: false, text: "" }),
      editFile: () => Effect.succeed({ isError: false, text: "" }),
      git: () => Effect.succeed({ isError: false, text: "" }),
      waitCue: () => Effect.void,
      tasks: new LiveTasks({
        scope: Scope.makeUnsafe(),
        tell: (event) => Effect.sync(() => void played.push(event)),
        nextId: () => `task-${++taskIds}`,
      }),
      wake: () => Effect.void,
      thread: () => Effect.void,
      output: () => Effect.void,
      toolId: Effect.sync(() => `t${++ids}`),
      askId: (cursor) => Effect.succeed(`a${cursor.join(".")}`),
    }
    const end = yield* playTurn(host, stepsOf(conversation, turn, ""))
    const said = played.flatMap((one) => (one._tag === "Say" ? [one.text] : []))
    const tools = played.flatMap((one) => (one._tag === "ToolUse" ? [one.tool] : []))
    return { end, played, asked, said, tools }
  })

describe("the core conversations", () => {
  it.effect("edit-and-test thinks, reads, edits, tests and says what it did", () =>
    Effect.gen(function* () {
      {
        const { end, played, said, tools } = yield* play(editAndTest, 0)
        assert.isNull(end.error)
        assert.deepStrictEqual(tools, [
          "TodoWrite",
          "Read",
          "Grep",
          "TodoWrite",
          "Edit",
          "TodoWrite",
          "Bash",
          "TodoWrite",
        ])
        assert.strictEqual(played[0]?._tag, "Draft")
        assert.isTrue(played.some((one) => one._tag === "Think"))
        assert.match(said.at(-1) ?? "", /Fixed/)
        // Every block is streamed before it lands, each draft a beginning of it.
        const drafts = played.flatMap((one) => (one._tag === "Draft" ? [one] : []))
        assert.isTrue(drafts.length > 4)
        for (const draft of drafts) {
          const block = played.find(
            (one) =>
              (one._tag === "Say" || one._tag === "Think") && one.text.startsWith(draft.text),
          )
          assert.isDefined(block)
        }
      }
      const second = yield* play(editAndTest, 1)
      assert.strictEqual(second.said.length, 1)
    }),
  )

  it.effect("asks allows once, scopes 'always' to a command, asks a question and a plan", () =>
    Effect.gen(function* () {
      const { end, asked, said } = yield* play(asks, 0, {
        decisions: [
          new Allow(),
          new Allow({ always: true }),
          new Answer({
            answers: {
              "Which branch should I start from?": "main",
              "What should I include in the merge request?": "Tests, Changelog",
            },
          }),
          new Allow(),
        ],
      })
      assert.isNull(end.error)
      assert.deepStrictEqual(
        asked.map((ask) => [ask.tool, ask.grants]),
        [
          ["Bash", ["Bash(git status:*)"]],
          ["Bash", ["Bash(npm test:*)"]],
          ["AskUserQuestion", []],
          ["ExitPlanMode", []],
        ],
      )
      assert.deepStrictEqual(said, [
        "I check the state of the repository before touching anything.",
        "One modified file, an untracked notes folder.",
        "The 112 tests pass.",
        "Noted: main, Tests, Changelog.",
        "Plan approved: I start with the branch.",
      ])

      // Denied and kept planning: the other branches.
      const other = yield* play(asks, 0, {
        decisions: [
          new Deny({ reason: "" }),
          new Deny({ reason: "" }),
          new Answer({ answers: {} }),
          new Deny({ reason: "" }),
        ],
      })
      assert.include(other.said, "All right, I run nothing.")
      assert.include(other.said, "I leave the tests aside.")
      assert.strictEqual(other.said.at(-1), "All right, I rework the plan. What is wrong with it?")
    }),
  )

  it.effect("long-turn edits sixteen files one by one, and goes on after the next message", () =>
    Effect.gen(function* () {
      const first = yield* play(longTurn, 0)
      assert.isNull(first.end.error)
      assert.strictEqual(first.tools.filter((tool) => tool === "Edit").length, 16)
      assert.deepStrictEqual(first.said.slice(1, 4), [
        "4 files of 16.",
        "8 files of 16.",
        "12 files of 16.",
      ])
      const next = yield* play(longTurn, 1)
      assert.strictEqual(next.tools.filter((tool) => tool === "Edit").length, 8)
      assert.strictEqual(next.said.at(-1), "Done: the rename is complete and the project compiles.")
    }),
  )
})
