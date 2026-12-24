import {
  Allow,
  Deny,
  isDave,
  type PermissionDecision,
  type PermissionRequest,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { CraftRegistry } from "../../../src/server/dave/index.ts"
import { Home } from "../../../src/server/platform/index.ts"
import { DAVE_REQUEST } from "../../../src/server/sessions/adapters/scripted/conversations/index.ts"
import { ClaudeCodeCalls, coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"

// The folders of what I make are watched, on a machine that may be busy.
vi.setConfig({ testTimeout: 30_000 })

const app = <A, E, R>(test: Effect.Effect<A, E, R>) =>
  test.pipe(Effect.provide(TestApp()), Effect.scoped, Effect.provide(NodeServices.layer))

const dave = Effect.gen(function* () {
  const client = yield* coreClient
  const { session } = yield* client.OpenDave({})
  let turns = 0
  /** What `tool` answers Dave, and the card it drew, answered with `decision`. */
  const calls = (tool: string, args: unknown, decision?: PermissionDecision) =>
    Effect.gen(function* () {
      turns += 1
      const wanted = turns
      yield* client.SendToSession({
        id: session,
        text: `call core_${tool} ${JSON.stringify(args)}`,
      })
      let card: PermissionRequest | null = null
      if (decision !== undefined) {
        const all = yield* first((yield* HeldSessions).changes, (held) =>
          held.some((one) => one.id === session && one.pending.length > 0),
        )
        card = all.find((one) => one.id === session)?.pending[0] ?? null
        yield* client.AnswerPermission({ id: session, requestId: card?.id ?? "", decision })
      }
      let finished = 0
      const entries = yield* client.WatchSession({ id: session }).pipe(
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === wanted),
        Stream.runCollect,
      )
      const result = [...entries]
        .flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))
        .at(-1)
      if (result === undefined) return yield* Effect.die("no tool result")
      const json = result.isError ? null : JSON.parse(result.text)
      return { card, text: result.text, isError: result.isError, json }
    })
  return { client, session, calls }
})

const yes = new Allow()
const no = new Deny({ reason: "No." })

describe("Dave", () => {
  it.live("is one conversation, mine, that writes where I make things and runs nothing", () =>
    app(
      Effect.gen(function* () {
        const { client, session, calls } = yield* dave
        assert.strictEqual((yield* client.OpenDave({})).session, session)
        yield* calls("dave_page", {})

        const held = yield* HeldSessions
        const one = yield* held.get(session)
        assert.strictEqual(one.grant.behind, "me")
        const opened = (yield* ClaudeCodeCalls).opened.findLast((it) => it.sessionId === session)
        assert.deepStrictEqual(opened?.disallowedTools, ["Bash", "WebFetch", "WebSearch"])
        const { schemas, variables, customEvents } = yield* Home
        const reach = yield* opened?.reach ?? Effect.succeed(null)
        assert.deepStrictEqual(reach?.edits, reach?.reads)
        assert.includeMembers([...(reach?.edits ?? [])], [schemas, variables, customEvents])

        // A new conversation takes the place of the one before.
        const next = yield* client.OpenDave({ fresh: true })
        assert.notStrictEqual(next.session, session)
        assert.deepStrictEqual(
          (yield* held.list).filter(isDave).map((it) => it.id),
          [next.session],
        )
      }),
    ),
  )

  it.live("knows what I can make, checks what it wrote, and deletes on my yes", () =>
    app(
      Effect.gen(function* () {
        const { calls } = yield* dave
        const fs = yield* FileSystem.FileSystem
        const { variables: folder } = yield* Home
        const guide = yield* calls("dave_guide", {})
        assert.deepStrictEqual(
          guide.json.kinds.map((one: { kind: string }) => one.kind),
          ["core.event", "core.schema", "core.variable"],
        )
        const one = yield* calls("dave_guide", { kind: "core.variable" })
        assert.strictEqual(one.json.folder, folder)
        assert.include(one.json.reference, "The file (version 1)")

        yield* fs.makeDirectory(folder, { recursive: true })
        const write = (value: unknown) =>
          fs.writeFileString(
            `${folder}/reviewers.json`,
            JSON.stringify({
              version: 1,
              name: "reviewers",
              description: "",
              type: "number",
              value,
            }),
          )
        const check = calls("dave_check", { kind: "core.variable", name: "reviewers" })
        yield* write("three")
        assert.isNotEmpty((yield* check).json.problems)
        yield* write(3)
        const right = yield* check
        assert.deepStrictEqual(right.json.problems, [])
        assert.strictEqual(right.json.page, "#/variables/v/reviewers")
        // Written by Dave, it is not approved: that stays mine.
        assert.isString(right.json.waits)

        const remove = { kind: "core.variable", name: "reviewers" }
        const kept = yield* calls("dave_remove", remove, no)
        assert.isTrue(kept.isError)
        assert.strictEqual(kept.card?.preview?.text, "reviewers")
        assert.isTrue(yield* fs.exists(`${folder}/reviewers.json`))
        yield* calls("dave_remove", remove, yes)
        assert.isFalse(yield* fs.exists(`${folder}/reviewers.json`))
        // Nothing to say yes to: no card.
        assert.isTrue((yield* calls("dave_remove", remove)).isError)
      }),
    ),
  )

  it.live("changes my settings on a card that says what changes, never what is mine alone", () =>
    app(
      Effect.gen(function* () {
        const { client, calls } = yield* dave
        const change = { values: { theme: "dark", runs: { atOnce: 2 } } }
        const { card } = yield* calls("dave_change_settings", change, yes)
        assert.deepStrictEqual(
          card?.preview?.facts.map((one) => one.value),
          ["system → dark", "4 → 2"],
        )
        const now = yield* first(client.WatchPreferences())
        assert.strictEqual(now.theme, "dark")
        assert.strictEqual(now.runs.atOnce, 2)
        assert.strictEqual(now.runs.keepDays, 30)

        const wider = yield* calls("dave_change_settings", {
          values: { sessions: { permissionMode: "auto" } },
        })
        assert.isTrue(wider.isError)
        assert.include(wider.text, "sessions.permissionMode")
        const none = yield* calls("dave_change_settings", { plugin: "nope", values: { a: 1 } })
        assert.isTrue(none.isError)
      }),
    ),
  )

  it.live("saves an automation that asks me first, changes it, and deletes it", () =>
    app(
      Effect.gen(function* () {
        const { client, calls } = yield* dave
        const given = {
          name: "After a failure",
          action: "agent:fix",
          on: ["core.run.failed"],
          gather: { quietMs: 60_000, atMostMs: 300_000 },
          perDay: 5,
          quiet: true,
        }
        const saved = yield* calls("dave_save_automation", given, yes)
        assert.strictEqual(saved.card?.preview?.text, "After a failure")
        const rulesNow = Effect.map(first(client.WatchAutomations()), (view) => view.rules)
        const [rule] = yield* rulesNow
        assert.deepInclude(rule, { owner: "core", enabled: true, allowed: null, standing: "ask" })

        const { id } = saved.json.saved ? { id: saved.json.saved } : { id: "" }
        yield* calls(
          "dave_save_automation",
          { id, name: "Off", action: "agent:fix", enabled: false },
          yes,
        )
        const [changed] = yield* rulesNow
        assert.deepInclude(changed, { id, name: "Off", enabled: false })
        assert.deepStrictEqual(changed?.on, ["core.run.failed"])
        // How it paces itself is no part of what was asked: it stays, until it is taken off.
        const pace = { gather: given.gather, perDay: 5, quiet: true }
        assert.deepInclude(changed, pace)
        const paced = { id, name: "Off", action: "agent:fix", gather: null, perDay: null }
        yield* calls("dave_save_automation", paced, yes)
        const [unpaced] = yield* rulesNow
        assert.notProperty(unpaced, "gather")
        assert.notProperty(unpaced, "perDay")
        assert.strictEqual(unpaced?.quiet, true)
        yield* calls("dave_remove_automation", { id }, yes)
        assert.deepStrictEqual(yield* rulesNow, [])
      }),
    ),
  )

  it.live("prepares a space I create myself, and knows the page I look at", () =>
    app(
      Effect.gen(function* () {
        const { client, calls } = yield* dave
        const { json } = yield* calls("dave_draft_space", { name: "Exports", follows: [] })
        const drafts = yield* first(client.WatchSpaceDrafts(), (all) => all.length > 0)
        assert.strictEqual(json.page, `#/focus/drafts/${drafts[0]?.id}`)
        assert.deepStrictEqual(yield* first(client.WatchSpaces()), [])

        yield* client.ShowDavePage({ path: "/runs", title: "Runs" })
        assert.deepStrictEqual((yield* calls("dave_page", {})).json, {
          path: "/runs",
          title: "Runs",
        })
      }),
    ),
  )
})

describe("Dave in a sandbox", () => {
  it.live("plays its conversation: it says what I made, then writes a variable and checks it", () =>
    app(
      Effect.gen(function* () {
        const { client, session } = yield* dave
        const fs = yield* FileSystem.FileSystem
        yield* client.SendToSession({ id: session, text: `${DAVE_REQUEST}?` })
        yield* client.SendToSession({ id: session, text: "Yes" })
        let finished = 0
        const entries = yield* client.WatchSession({ id: session }).pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === 2),
          Stream.runCollect,
        )
        const results = [...entries].flatMap(({ event }) =>
          event._tag === "ToolResult" ? [event] : [],
        )
        assert.deepStrictEqual(
          results.filter((one) => one.isError),
          [],
        )
        assert.deepStrictEqual(JSON.parse(results.at(-1)?.text ?? "").problems, [])
        assert.isTrue(yield* fs.exists(`${(yield* Home).variables}/reviewers.json`))
      }),
    ),
  )
})

describe("what I make", () => {
  it.effect("is registered under its owner, once", () =>
    Effect.gen(function* () {
      const crafts = yield* CraftRegistry
      const craft = {
        name: "agent",
        description: "",
        folder: "/x",
        files: "<name>.json",
        reference: Effect.succeed(""),
        list: Effect.succeed([]),
        remove: () => Effect.void,
      }
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* crafts.register("agents", craft)
          assert.deepStrictEqual(
            (yield* crafts.list).map((one) => one.id),
            ["agents.agent"],
          )
          assert.strictEqual((yield* Effect.exit(crafts.register("agents", craft)))._tag, "Failure")
        }),
      )
      assert.deepStrictEqual(yield* crafts.list, [])
      const badly = Effect.scoped(crafts.register("agents", { ...craft, name: "An agent" }))
      assert.strictEqual((yield* Effect.exit(badly))._tag, "Failure")
    }).pipe(Effect.provide(CraftRegistry.layer)),
  )
})
