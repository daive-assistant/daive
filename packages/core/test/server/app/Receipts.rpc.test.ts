import { readFileSync } from "node:fs"
import {
  ME_GRANT,
  type Receipt,
  type ReceiptSummary,
  receiptsOf,
  type SessionEntry,
  VOCABULARY_ONLY,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Stream } from "effect"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { eventually } from "../../helpers.ts"

// Two Daives one after the other: more than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** The receipt of each turn, cut at my messages as the page cuts them. */
const receiptsIn = (entries: ReadonlyArray<SessionEntry>, folder: string) =>
  receiptsOf(
    entries,
    entries.flatMap((entry) => (entry.event._tag === "UserMessage" ? [entry.seq] : [])),
    { folder, known: VOCABULARY_ONLY },
  )

/** The entries of `id` until the one `last` finds. */
const entriesUntil = (id: string, last: (entry: SessionEntry) => boolean) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    return yield* sessions.watch(id).pipe(Stream.takeUntil(last), Stream.runCollect)
  })

/** A summary with the hour of its check set to 0: the hour is the clock's. */
const timeless = (summary: ReceiptSummary | null | undefined) =>
  summary === null || summary === undefined || summary.check === null
    ? summary
    : { ...summary, check: { ...summary.check, at: 0 } }

const shape = (receipt: Receipt | undefined) => ({
  signal: receipt?.signal,
  files: receipt?.files.map((file) => [file.path, file.inert]),
  commands: receipt?.commands.map((command) => [command.command, command.outcome]),
  editedAfter: receipt?.editedAfter,
})

describe("the receipt of a scripted conversation", () => {
  it.live("edit-after-check is stale, written for real, and still so after a restart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-receipts-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      const daive = TestApp({ home })
      const expected = {
        signal: "stale" as const,
        files: [
          ["CHANGELOG.md", true],
          ["billing/invoice.mjs", false],
          ["billing/invoice.test.mjs", false],
        ],
        commands: [["node --test billing/invoice.test.mjs", "passed"]],
        editedAfter: ["billing/invoice.mjs"],
      }

      const expectedSummary = {
        signal: "stale" as const,
        files: 3,
        ran: 1,
        failed: 0,
        editedAfter: ["billing/invoice.mjs"],
        editedAfterCount: 1,
        check: {
          checks: ["test" as const],
          outcome: "passed" as const,
          by: "claude" as const,
          at: 0,
        },
      }

      const id = yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const { id } = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Receipts" })
        const ended = yield* Effect.forkScoped(
          entriesUntil(id, (entry) => entry.event._tag === "TurnFinished"),
        )
        yield* sessions.send(id, "/conversation edit-after-check")
        const entries = yield* Fiber.join(ended)
        const [receipt] = receiptsIn([...entries], folder)
        assert.deepStrictEqual(shape(receipt), expected)
        assert.isNumber(receipt?.costUsd)
        // The session keeps the summary of its whole conversation, ready before its end was told.
        const summary = (yield* sessions.get(id)).receipt
        assert.isNumber(summary?.check?.at)
        assert.deepStrictEqual(timeless(summary), expectedSummary)
        return id
      }).pipe(Effect.provide(daive), Effect.scoped)

      // The files are real, and the last write broke the test.
      assert.include(readFileSync(`${folder}/billing/invoice.mjs`, "utf8"), "Math.round(line.")
      assert.include(readFileSync(`${folder}/billing/invoice.test.mjs`, "utf8"), "node:test")

      // Read back from the transcript, the line is the same, without its cost.
      yield* Effect.gen(function* () {
        const entries = yield* entriesUntil(
          id,
          (entry) =>
            entry.event._tag === "AssistantText" && entry.event.text === "Fixed. All tests pass.",
        )
        assert.isTrue(entries[0]?.rebuilt)
        const [receipt] = receiptsIn([...entries], folder)
        assert.deepStrictEqual(shape(receipt), expected)
        assert.isNull(receipt?.costUsd)
        assert.isNull(receipt?.commands[0]?.at)
        // Kept in `sessions.json`, as states and references: never the command.
        const kept = (yield* (yield* HeldSessions).get(id)).receipt
        assert.isNumber(kept?.check?.at)
        assert.deepStrictEqual(timeless(kept), expectedSummary)
        const file = yield* (yield* FileSystem.FileSystem).readFileString(`${home}/sessions.json`)
        assert.match(file, /"signal": "stale"/)
        assert.notInclude(file, "node --test")
      }).pipe(Effect.provide(daive), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("edit-and-test is fresh; the others are unclear or stale as they should", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-receipts-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        /** The signal the session keeps after each conversation. */
        const kept = new Map<string, string | undefined>()
        const play = (conversation: string) =>
          Effect.gen(function* () {
            const { id } = yield* sessions.create({
              grant: ME_GRANT,
              cwd: folder,
              title: conversation,
            })
            const ended = yield* Effect.forkScoped(
              entriesUntil(id, (entry) => entry.event._tag === "TurnFinished"),
            )
            yield* sessions.send(id, `/conversation ${conversation}`)
            const entries = yield* Fiber.join(ended)
            kept.set(conversation, (yield* sessions.get(id)).receipt?.signal)
            return receiptsIn([...entries], folder)[0]
          })
        const fresh = yield* play("edit-and-test")
        assert.strictEqual(fresh?.signal, "fresh")
        assert.strictEqual(kept.get("edit-and-test"), "fresh")
        assert.deepStrictEqual(
          fresh?.files.map((file) => file.path),
          ["src/billing/invoice.ts"],
        )

        const piped = yield* play("check-piped")
        assert.strictEqual(piped?.signal, "unclear")
        assert.strictEqual(piped?.check?.unclear, "piped")
        assert.strictEqual(piped?.check?.rerun, "cd billing && node --test")

        const lint = yield* play("lint-after-edit")
        assert.strictEqual(lint?.signal, "stale")
        assert.isTrue(lint?.weakerSince)
        assert.deepStrictEqual(lint?.check?.checks, ["test"])

        const subagent = yield* play("subagent-after")
        assert.strictEqual(subagent?.signal, "unclear")
        assert.isTrue(subagent?.subagentAfter)
        // What each session keeps is what the page computes.
        assert.strictEqual(kept.get("check-piped"), "unclear")
        assert.strictEqual(kept.get("lint-after-edit"), "stale")
        assert.strictEqual(kept.get("subagent-after"), "unclear")
      }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("running the check again shows the broken edit: it failed, by me, exit 1", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-receipts-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const client = yield* coreClient
        const { id } = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Rerun" })
        const ended = yield* Effect.forkScoped(
          entriesUntil(id, (entry) => entry.event._tag === "TurnFinished"),
        )
        yield* sessions.send(id, "/conversation edit-after-check")
        const [stale] = receiptsIn([...(yield* Fiber.join(ended))], folder)
        assert.strictEqual(stale?.signal, "stale")
        // What `Shift+R` runs: the check alone, whole.
        const rerun = stale?.check?.rerun
        assert.strictEqual(rerun, "node --test billing/invoice.test.mjs")
        yield* eventually(sessions.get(id), (now) => now.status === "idle")

        yield* client.RunCommand({ id, command: rerun ?? "" })
        // The output goes to Claude, who answers: a second turn.
        let finished = 0
        const entries = yield* sessions.watch(id).pipe(
          Stream.takeUntil((entry) => entry.event._tag === "TurnFinished" && ++finished === 2),
          Stream.runCollect,
        )
        const receipts = receiptsIn([...entries], folder)
        const last = receipts.at(-1)
        assert.strictEqual(last?.signal, "failed")
        assert.strictEqual(last?.check?.by, "me")
        assert.strictEqual(last?.check?.outcome, "failed")
        assert.strictEqual(last?.check?.exitCode, 1)
        assert.isNull(last?.check?.unclear)
        // The session keeps it, and the message did not wait for a turn: not overlapped.
        const kept = yield* eventually(sessions.get(id), (now) => now.receipt?.signal === "failed")
        assert.strictEqual(kept.receipt?.signal, "failed")
        assert.strictEqual(kept.receipt?.check?.by, "me")
      }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("a session moved to another folder reads its conversation again for its summary", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-receipts-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      const moved = yield* fs.makeTempDirectoryScoped({ prefix: "daive-moved-" })
      yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const { id } = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Moved" })
        const ended = yield* Effect.forkScoped(
          entriesUntil(id, (entry) => entry.event._tag === "TurnFinished"),
        )
        yield* sessions.send(id, "/conversation edit-after-check")
        yield* Fiber.join(ended)
        // Its turn ended: it rests before it can be moved.
        const before = (yield* eventually(sessions.get(id), (now) => now.status === "idle")).receipt
        assert.strictEqual(before?.signal, "stale")
        const after = (yield* sessions.relocate(id, moved)).receipt
        assert.strictEqual(after?.signal, "stale")
        assert.strictEqual(after?.files, 3)
        assert.deepStrictEqual(after?.editedAfter, ["billing/invoice.mjs"])
      }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
