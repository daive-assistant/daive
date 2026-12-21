import { type CheckKind, ME_GRANT, type ReceiptSummary } from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Stream } from "effect"
import { Preferences } from "../../../src/server/settings/index.ts"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"

vi.setConfig({ testTimeout: 30_000 })

const EDITED = {
  tool: "Edit",
  input: { file_path: "src/invoice.ts", old_string: "a", new_string: "b" },
  result: "The file src/invoice.ts has been updated successfully.",
} as const

/** An edit, then `pnpm verify`: a command of the project's own. */
const VERIFY = conversation("verify-run", {
  turns: [
    [
      step.tool(EDITED),
      step.tool({ tool: "Bash", input: { command: "pnpm verify" }, result: "all good" }),
      step.say("Verified."),
    ],
  ],
})

/** An edit, then `./ci.sh`: a command only my own list knows. */
const CI = conversation("ci-run", {
  turns: [
    [
      step.tool(EDITED),
      step.tool({ tool: "Bash", input: { command: "./ci.sh" }, result: "all good" }),
      step.say("Checked."),
    ],
  ],
})

const PACKAGE = (scripts: Readonly<Record<string, string>>) => JSON.stringify({ scripts })

/** A folder of its own, with `files` in it. */
const folderWith = (files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-checks-" })
    for (const [name, text] of Object.entries(files))
      yield* fs.writeFileString(`${cwd}/${name}`, text)
    return cwd
  })

/** What the session `id` keeps of its conversation once it ended a turn (`n` of them). */
const summaryAfter = (id: string, turns: number) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    let ended = 0
    yield* sessions.watch(id).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++ended === turns),
      Stream.runDrain,
    )
    return (yield* sessions.get(id)).receipt
  })

const play = (cwd: string, text: string, turns = 1) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const { id } = yield* sessions.create({ grant: ME_GRANT, cwd, title: "Checks" })
    const ended = yield* Effect.forkScoped(summaryAfter(id, turns))
    yield* sessions.send(id, text)
    return { id, summary: yield* Fiber.join(ended) }
  })

/** My own list of checks (Settings › Sessions). */
const mine = (checks: ReadonlyArray<{ prefix: string; checks: ReadonlyArray<CheckKind> }>) =>
  Effect.gen(function* () {
    const preferences = yield* Preferences
    const now = yield* preferences.get
    yield* preferences.set({ sessions: { ...now.sessions, checks } })
  })

const signalOf = (summary: ReceiptSummary | null | undefined) => summary?.signal

describe("what a project calls its checks", () => {
  it.live("ListReceiptChecks reads package.json, again when it changes, and my own list", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const cwd = yield* folderWith({
        "package.json": PACKAGE({ verify: "biome check && vitest run", dev: "vite" }),
      })
      const sessions = yield* HeldSessions
      const client = yield* coreClient
      const { id } = yield* sessions.create({ grant: ME_GRANT, cwd, title: "Checks" })

      assert.deepStrictEqual(yield* client.ListReceiptChecks({ id }), {
        scripts: { verify: ["test", "lint"] },
        extra: [],
      })

      yield* fs.writeFileString(
        `${cwd}/package.json`,
        PACKAGE({ verify: "biome check && vitest run", release: "pnpm test && pnpm build" }),
      )
      assert.deepStrictEqual((yield* client.ListReceiptChecks({ id })).scripts, {
        verify: ["test", "lint"],
        release: ["test", "build"],
      })

      yield* mine([{ prefix: "./ci.sh", checks: ["test"] }])
      assert.deepStrictEqual((yield* client.ListReceiptChecks({ id })).extra, [
        { prefix: "./ci.sh", checks: ["test"] },
      ])

      // A file over 64 KiB, one that does not read, and none: no script.
      yield* fs.writeFileString(
        `${cwd}/package.json`,
        PACKAGE({ verify: "vitest", pad: "x".repeat(70_000) }),
      )
      assert.deepStrictEqual((yield* client.ListReceiptChecks({ id })).scripts, {})
      yield* fs.writeFileString(`${cwd}/package.json`, "{ nope")
      assert.deepStrictEqual((yield* client.ListReceiptChecks({ id })).scripts, {})
      yield* fs.remove(`${cwd}/package.json`)
      assert.deepStrictEqual((yield* client.ListReceiptChecks({ id })).scripts, {})

      const refused = yield* Effect.flip(client.ListReceiptChecks({ id: "nope" }))
      assert.strictEqual(refused._tag, "Refused")
    }).pipe(
      Effect.scoped,
      Effect.provide(TestApp({ conversations: [VERIFY, CI] })),
      Effect.provide(NodeServices.layer),
    ),
  )

  it.live("a command known only to the project counts in the receipt a session keeps", () =>
    Effect.gen(function* () {
      const withScript = yield* folderWith({
        "package.json": PACKAGE({ verify: "biome check && vitest run" }),
      })
      const without = yield* folderWith({})

      // `pnpm verify` is known to its project's folder, and to no other.
      assert.strictEqual(
        signalOf((yield* play(withScript, "/conversation verify-run")).summary),
        "fresh",
      )
      assert.strictEqual(
        signalOf((yield* play(without, "/conversation verify-run")).summary),
        "unchecked",
      )
    }).pipe(
      Effect.scoped,
      Effect.provide(TestApp({ conversations: [VERIFY, CI] })),
      Effect.provide(NodeServices.layer),
    ),
  )

  it.live("adding a command to my list changes the receipt of a conversation already had", () =>
    Effect.gen(function* () {
      const cwd = yield* folderWith({})
      const sessions = yield* HeldSessions
      const first = yield* play(cwd, "/conversation ci-run")
      assert.strictEqual(signalOf(first.summary), "unchecked")

      yield* mine([{ prefix: "./ci.sh", checks: ["test"] }])
      // Its next turn reads the words again, and the whole conversation with them.
      const ended = yield* Effect.forkScoped(summaryAfter(first.id, 2))
      yield* sessions.send(first.id, "Thanks.")
      assert.strictEqual(signalOf(yield* Fiber.join(ended)), "fresh")
      assert.strictEqual(signalOf((yield* sessions.get(first.id)).receipt), "fresh")

      // And taking it off again.
      yield* mine([])
      const again = yield* Effect.forkScoped(summaryAfter(first.id, 3))
      yield* sessions.send(first.id, "Thanks again.")
      assert.strictEqual(signalOf(yield* Fiber.join(again)), "unchecked")
    }).pipe(
      Effect.scoped,
      Effect.provide(TestApp({ conversations: [VERIFY, CI] })),
      Effect.provide(NodeServices.layer),
    ),
  )
})
