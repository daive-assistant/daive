import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { until } from "@daive/sandbox/testing"
import { PluginContext, PluginFiles } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, SubscriptionRef } from "effect"
import { down, up } from "../src/sandbox/cues.ts"
import { databaseUrlOf } from "../src/sandbox/state.ts"
import { NOTES } from "../src/sandbox/world.ts"
import { makeNotes, type NoteFile, noteFile } from "../src/server/application/notes.ts"
import type { NoteDraft, NoteInput } from "../src/shared/index.ts"
import { app, connected } from "./fixtures/connected.ts"
import { memoryFiles } from "./fixtures/memoryFiles.ts"
import { refusalOf, refusedAs, writing } from "./fixtures/writing.ts"

/** My notes: drafts until Notion has them, sent on my gesture, once. */

const note = (more: Partial<NoteInput> = {}): NoteInput => ({
  id: "one",
  text: "\nThe export skips the archived rows\nSeen <b>twice</b>.\n",
  about: { kind: "gitlab.merge_request", id: "42", label: "api!42", url: "https://git.example/42" },
  link: true,
  ...more,
})

/** My notes over the fake Notion, on the drafts `held` (a restart keeps them). */
const start = (files = memoryFiles()) =>
  Effect.gen(function* () {
    const parts = yield* writing
    // Notes are mine: what Claude may do is not asked.
    parts.state.allowWrites = false
    const folder = mkdtempSync(join(tmpdir(), "notion-notes-"))
    yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(folder, { recursive: true })))
    // The folder says which drafts there are; the files say what they hold.
    for (const name of files.held.keys()) {
      mkdirSync(dirname(join(folder, name)), { recursive: true })
      writeFileSync(join(folder, name), "")
    }
    const open = makeNotes({ follows: parts.follows, writer: parts.writer }).pipe(
      Effect.provideService(PluginFiles, files.service),
      Effect.provideService(PluginContext, {
        dataDirectory: folder,
      } as unknown as PluginContext["Service"]),
      Effect.provide(NodeServices.layer),
    )
    return { ...parts, files, notes: yield* open }
  })

const statesOf = (drafts: ReadonlyArray<NoteDraft>) => drafts.map(({ id, state }) => [id, state])

describe("my notes", () => {
  it.live("leave with writing off, their first line the title, and the draft goes", () =>
    Effect.gen(function* () {
      const { notes, page, fake, files } = yield* start()
      yield* notes.save(note())
      const sent = yield* notes.send("one", false)
      assert.strictEqual(sent._tag, "Sent")
      if (sent._tag !== "Sent") return
      const made = yield* page(sent.page)
      assert.strictEqual(made.source, NOTES.source)
      assert.strictEqual(made.title, "The export skips the archived rows")
      assert.include(made.markdown, "Seen <b>twice</b>.")
      assert.include(made.markdown, "About [api!42](https://git.example/42)")
      assert.deepStrictEqual((yield* SubscriptionRef.get(fake.world)).notified, [])
      assert.deepStrictEqual(notes.drafts(), [])
      assert.isFalse(files.held.has(noteFile("one")))
      // A keystroke that arrives late brings nothing back, and nothing leaves twice.
      assert.strictEqual((yield* refusalOf(notes.save(note()))).key, "note.refused.missing")
      assert.strictEqual((yield* refusalOf(notes.send("one", true))).key, "note.refused.missing")
      assert.strictEqual(fake.writes.length, 1)
    }).pipe(Effect.scoped),
  )

  it.live("link nothing when I untick the box", () =>
    Effect.gen(function* () {
      const { notes, page } = yield* start()
      yield* notes.save(note({ link: false }))
      const sent = yield* notes.send("one", false)
      if (sent._tag === "Sent") assert.notInclude((yield* page(sent.page)).markdown, "About")
      else assert.fail("not sent")
    }).pipe(Effect.scoped),
  )

  it.live("stay a draft when Notion is down (notion-down), and leave once it is back", () =>
    Effect.gen(function* () {
      const { notes, fake, state } = yield* start()
      yield* notes.save(note())
      yield* fake.change(down)
      assert.strictEqual(
        (yield* refusalOf(notes.send("one", false))).key,
        "note.refused.unreachable",
      )
      assert.deepStrictEqual(statesOf(notes.drafts()), [["one", "kept"]])
      assert.strictEqual(state.sent, 0)
      yield* fake.change(up)
      assert.strictEqual((yield* notes.send("one", false))._tag, "Sent")
    }).pipe(Effect.scoped),
  )

  it.live("make one page only when Notion does not say it kept it (notion-503-saved)", () =>
    Effect.gen(function* () {
      const { notes, unanswered, fake, state } = yield* start()
      yield* notes.save(note())
      yield* unanswered("saved-untold")
      const first = yield* notes.send("one", false)
      assert.deepStrictEqual(first, { _tag: "Uncertain", look: databaseUrlOf(NOTES.database) })
      assert.deepStrictEqual(statesOf(notes.drafts()), [["one", "uncertain"]])
      // Asked again without my « Send again »: still nothing more leaves, edited or not.
      yield* notes.save(note({ text: "Again" }))
      assert.strictEqual((yield* notes.send("one", false))._tag, "Uncertain")
      assert.strictEqual(state.sent, 1)
      assert.strictEqual(fake.writes.length, 1)
      assert.strictEqual((yield* notes.send("one", true))._tag, "Sent")
      assert.strictEqual(fake.writes.length, 2)
    }).pipe(Effect.scoped),
  )

  it.live("are done when the 503 names the page it kept", () =>
    Effect.gen(function* () {
      const { notes, unanswered, fake } = yield* start()
      yield* notes.save(note())
      yield* unanswered("saved")
      assert.strictEqual((yield* notes.send("one", false))._tag, "Sent")
      assert.strictEqual(fake.writes.length, 1)
      assert.deepStrictEqual(notes.drafts(), [])
    }).pipe(Effect.scoped),
  )

  it.live("leave once however many times I press, and take no keystroke on their way", () =>
    Effect.gen(function* () {
      const { notes, state, fake } = yield* start()
      yield* notes.save(note())
      const seen: Array<unknown> = []
      state.before = Effect.gen(function* () {
        seen.push(statesOf(notes.drafts()))
        seen.push((yield* refusalOf(notes.save(note({ text: "Late" })))).key)
        seen.push((yield* refusalOf(notes.send("one", true))).key)
      }).pipe(Effect.orDie)
      assert.strictEqual((yield* notes.send("one", false))._tag, "Sent")
      assert.deepStrictEqual(seen, [
        [["one", "sending"]],
        "note.refused.sending",
        "note.refused.sending",
      ])
      assert.strictEqual(fake.writes.length, 1)
    }).pipe(Effect.scoped),
  )

  it.live("come back uncertain when Daive stopped while one was leaving", () =>
    Effect.gen(function* () {
      const files = memoryFiles()
      const draft = (id: string, state: NoteDraft["state"], savedAt: number) =>
        files.held.set(noteFile(id), {
          version: 1,
          draft: { ...note({ id }), state, savedAt },
        } satisfies NoteFile)
      draft("cut", "sending", 1)
      draft("kept", "kept", 2)
      const { notes, state } = yield* start(files)
      assert.deepStrictEqual(statesOf(notes.drafts()), [
        ["kept", "kept"],
        ["cut", "uncertain"],
      ])
      assert.strictEqual((yield* notes.send("cut", false))._tag, "Uncertain")
      assert.strictEqual(state.sent, 0)
    }).pipe(Effect.scoped),
  )

  it.live("are refused empty, without a notes database, or by Notion, and are kept", () =>
    Effect.gen(function* () {
      const { notes, state } = yield* start()
      yield* notes.save(note({ text: " \n " }))
      assert.strictEqual((yield* refusalOf(notes.send("one", false))).key, "note.refused.empty")
      yield* notes.save(note())
      state.fails = refusedAs("failed", 400)
      assert.strictEqual((yield* refusalOf(notes.send("one", false))).key, "note.refused.failed")
      state.fails = refusedAs("limited", 429)
      assert.strictEqual((yield* refusalOf(notes.send("one", false))).key, "write.limited")
      state.follows = []
      assert.strictEqual((yield* refusalOf(notes.send("one", false))).key, "write.noNotes")
      assert.deepStrictEqual(statesOf(notes.drafts()), [["one", "kept"]])
      yield* notes.drop("one")
      assert.deepStrictEqual(notes.drafts(), [])
      assert.strictEqual(state.sent, 0)
    }).pipe(Effect.scoped),
  )
})

describe("my notes, in the app", () => {
  it.live(
    "are saved, told and sent, with writing off",
    () =>
      Effect.gen(function* () {
        const { fake, notion } = yield* connected(false)
        yield* notion.SaveNoteDraft(note())
        const drafts = (count: number) =>
          until(
            notion.WatchNotion(),
            (state) => state._tag === "Ready" && state.notes.drafts.length === count,
          )
        yield* drafts(1)
        assert.strictEqual((yield* notion.SendNote({ id: "one" }))._tag, "Sent")
        yield* drafts(0)
        assert.strictEqual(fake.writes.length, 1)
        // Its list shows it at once, not a minute later.
        const [, notes] = yield* until(
          notion.WatchNotion(),
          (state) => state._tag === "Ready" && state.followed.length === 2,
        ).pipe(Effect.map((state) => (state._tag === "Ready" ? state.followed : [])))
        yield* until(notion.WatchPages({ follow: notes?.follow.id ?? "", filter: "" }), (page) =>
          page.items.some((one) => one.page.title === "The export skips the archived rows"),
        )
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )
})
