import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, HeldSessions, until } from "@daive/sandbox/testing"
import {
  Allow,
  type CatalogSnapshot,
  Deny,
  ME_GRANT,
  type OperationPreview,
  type Session,
  type SessionEntry,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Fiber, Stream, SubscriptionRef } from "effect"
import { pageEdited, statusMoved } from "../src/sandbox/cues.ts"
import { userMention } from "../src/sandbox/state.ts"
import {
  ANA,
  BOB,
  EVERY_COLUMN,
  LOGIN_NEED,
  ME,
  NOTES,
  SALARY,
  TASKS,
  taskId,
  VISIBLE_COLUMNS,
} from "../src/sandbox/world.ts"
import { NEVER_SENT } from "../src/server/domain/writes.ts"
import { addressOf, PAGE_KIND } from "../src/shared/index.ts"
import { app, connected, PLUGIN } from "./fixtures/connected.ts"
import { keyOf, refusalOf, refusedAs, refusedByVault, TASK, writing } from "./fixtures/writing.ts"

/**
 * One door to write to Notion: the adapter's `write`, called once in the plugin, by the writer,
 * marked as Daive's own. What it can send is the closed list of `domain/writes.ts`, four routes.
 * Every write of Claude's is made by `writeFunction`, which declares it a write and checks that it
 * may leave, before its card and when it runs; none is tried again. A new write is a decision, never
 * a line slipped in elsewhere.
 */

// ——— On the code ———

const SERVER = fileURLToPath(new URL("../src/server", import.meta.url))

/** `text` without its comments: a string that holds `//` (an address) is left alone. */
const codeOf = (text: string): string =>
  text.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|(?<![:\\/])\/\/[^\n]*/g,
    (_all, kept: string | undefined) => kept ?? " ",
  )

interface Source {
  readonly path: string
  readonly code: string
}

const sourcesOf = (directory: string): ReadonlyArray<Source> =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourcesOf(path)
    if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) return []
    return [{ path: relative(SERVER, path), code: codeOf(readFileSync(path, "utf8")) }]
  })

const SOURCES = sourcesOf(SERVER)
const codeAt = (path: string) => SOURCES.find((one) => one.path === path)?.code ?? ""

const occurrences = (pattern: RegExp, files: ReadonlyArray<Source> = SOURCES) =>
  Object.fromEntries(
    files.flatMap(({ path, code }) => {
      const count = code.match(new RegExp(pattern.source, "g"))?.length ?? 0
      return count === 0 ? [] : [[path, count]]
    }),
  )

/** The adapter's `write`, however it is reached from what is called `api`. */
const DOOR = /\bapi\s*(\?\.|\.)\s*write\b|\bapi\s*\[|\{[^{}]*\bwrite\b[^{}]*\}\s*=\s*api\b/

describe("the plugin's writes to Notion, on the code", () => {
  it("are judged without the comments, and see an alias of the door", () => {
    const files = [
      { path: "comment.ts", code: codeOf("// api.write(x)\n/* api.write(y) */ ok()") },
      { path: "address.ts", code: codeOf('const a = "https://x"; api.write(b)') },
      { path: "alias.ts", code: codeOf("const { write: send } = api") },
      { path: "indexed.ts", code: codeOf('api["write"](a)') },
    ]
    assert.deepStrictEqual(occurrences(DOOR, files), {
      "address.ts": 1,
      "alias.ts": 1,
      "indexed.ts": 1,
    })
  })

  it("leave by one call, the writer's, with a request of the closed list", () => {
    assert.deepStrictEqual(occurrences(DOOR), { "application/writer.ts": 1 })
    assert.match(
      codeAt("application/writer.ts"),
      /const request = requestOf\(write\)[\s\S]{0,200}return yield\* api\.write\(c, request\)/,
    )
    // Each time inside `sources.writing`: Daive's own, no news.
    assert.deepStrictEqual(occurrences(/\bsent\(c,/), { "application/writer.ts": 2 })
    assert.deepStrictEqual(occurrences(/\bsources\s*\.writing\(/), { "application/writer.ts": 2 })
    // Only the operations and my notes reach the writer.
    assert.deepStrictEqual(
      Object.keys(
        occurrences(/\bwriter\s*\.\s*(replace|insert|setProperties|comment|create)\b/),
      ).sort(),
      ["application/notes.ts", "application/operations.ts"],
    )
    assert.deepStrictEqual(occurrences(/\bwriter\s*\.\s*create\b/), {
      "application/notes.ts": 1,
      "application/operations.ts": 1,
    })
  })

  it("are four routes: nothing throws away, moves, locks nor replaces a whole page", () => {
    const routes = SOURCES.flatMap(({ path, code }) =>
      [...code.matchAll(/method:\s*"(\w+)",\s*path:\s*"([^"]*)"/g)].map(
        ([, method, route]) => `${path}: ${method} ${route}`,
      ),
    )
    assert.deepStrictEqual(routes.sort(), [
      "domain/writes.ts: PATCH /v1/pages/{id}",
      "domain/writes.ts: PATCH /v1/pages/{id}/markdown",
      "domain/writes.ts: POST /v1/comments",
      "domain/writes.ts: POST /v1/pages",
    ])
    for (const never of NEVER_SENT) {
      const named = Object.keys(occurrences(new RegExp(`\\b${never}\\s*:\\s*true`)))
      assert.deepStrictEqual(named, [], never)
    }
  })

  it("are each made by writeFunction, the one that declares a write", () => {
    assert.deepStrictEqual(occurrences(/\beffect:\s*"write"/), { "application/writes.ts": 1 })
    assert.deepStrictEqual(occurrences(/\bwriteFunction<(HeldPage|null)>\(/), {
      "application/operations.ts": 5,
    })
    assert.deepStrictEqual(occurrences(/\bregisterOperation\b/), { "application/operations.ts": 2 })
    assert.deepStrictEqual(occurrences(/\bregisterFunction\b/), {})
  })

  it("are never tried again", () => {
    for (const path of ["writer", "writes", "operations", "notes"]) {
      const code = codeAt(`application/${path}.ts`).replaceAll(/"(?:\\.|[^"\\])*"|`[^`]*`/g, '""')
      assert.notMatch(code, /\bretry\b|\brepeat\b|\bSchedule\b/, path)
    }
  })

  it("reach the network by the adapter alone", () => {
    assert.deepStrictEqual(Object.keys(occurrences(/\bmakeRemoteClient\b|["']effect\/http["']/)), [
      "adapters/rest.ts",
    ])
    assert.deepStrictEqual(
      occurrences(
        /\bfetch\s*\(|["']node:(https?|http2|net|tls|dgram)["']|["'](undici|axios|got)["']/,
      ),
      {},
    )
  })
})

// ——— On the fake Notion, the other parts by hand ———

const factKeys = (preview: OperationPreview) => preview.facts.map(({ label }) => keyOf(label))
const facts = (preview: OperationPreview) =>
  Object.fromEntries(preview.facts.map(({ label, value }) => [keyOf(label), value]))

const ADD = { text: "- Visible columns only.", after: "Decisions" }
const EDIT = { old: EVERY_COLUMN, new: VISIBLE_COLUMNS }

/** A write given its card, then its yes. */
type Writing = Effect.Success<typeof writing>
const worldOf = (it: Writing) => SubscriptionRef.get(it.fake.world)
const done = (it: Writing, ...[id, page, input]: Parameters<Writing["card"]>) =>
  Effect.andThen(it.card(id, page, input), it.run(id, page, input))

describe("what a write needs to leave", () => {
  it.live("refuses with writing off, before the card and as it leaves", () =>
    Effect.gen(function* () {
      const it = yield* writing
      yield* it.card("add_to_page", TASK, ADD)
      it.state.allowWrites = false
      const card = yield* refusalOf(it.card("add_to_page", TASK, ADD))
      assert.strictEqual(card.key, "write.off")
      assert.include(card.reason, "Do not retry")
      // I said yes to a card, and turned writing off since.
      assert.strictEqual((yield* refusalOf(it.run("add_to_page", TASK, ADD))).key, "write.off")
      assert.strictEqual(it.state.sent, 0)
    }).pipe(Effect.scoped),
  )

  it.live("refuses with writing turned off while the page is read again", () =>
    Effect.gen(function* () {
      const it = yield* writing
      yield* it.card("add_to_page", TASK, ADD)
      it.state.reading = Effect.sync(() => {
        it.state.allowWrites = false
      })
      assert.strictEqual((yield* refusalOf(it.run("add_to_page", TASK, ADD))).key, "write.off")
      it.state.allowWrites = true
      it.state.reading = Effect.sync(() => void it.state.shown.delete(TASK))
      assert.strictEqual((yield* refusalOf(it.run("add_to_page", TASK, ADD))).key, "shown.notShown")
      assert.strictEqual(it.state.sent, 0)
    }).pipe(Effect.scoped),
  )

  it.live("refuses a page I have not shown, or no longer", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const salary = yield* refusalOf(it.card("comment_page", SALARY.id, { body: "Hello" }))
      assert.strictEqual(salary.key, "shown.notShown")
      yield* it.card("add_to_page", TASK, ADD)
      it.state.shown.delete(TASK)
      const run = yield* refusalOf(it.run("add_to_page", TASK, ADD))
      assert.strictEqual(run.key, "shown.notShown")
      it.state.shown.add(TASK)
      it.state.connected = false
      assert.strictEqual((yield* refusalOf(it.run("add_to_page", TASK, ADD))).key, "connect.title")
      assert.strictEqual(it.state.sent, 0)
    }).pipe(Effect.scoped),
  )

  it.live("sends nothing that no card showed", () =>
    Effect.gen(function* () {
      const it = yield* writing
      assert.strictEqual((yield* refusalOf(it.run("add_to_page", TASK, ADD))).key, "write.cardGone")
      assert.strictEqual(it.state.sent, 0)
    }).pipe(Effect.scoped),
  )
})

describe("edit_page and add_to_page", () => {
  it.live("replace one place and add after a heading, sent once, told as Daive's own", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const card = yield* it.card("edit_page", TASK, EDIT)
      assert.strictEqual(card.text, VISIBLE_COLUMNS)
      assert.strictEqual(facts(card)["operation.edit.old"], EVERY_COLUMN)
      assert.include(factKeys(card), "write.followers")
      assert.deepStrictEqual(it.kept(), [])
      yield* it.run("edit_page", TASK, EDIT)
      yield* done(it, "add_to_page", TASK, ADD)
      const { markdown } = yield* it.page(TASK)
      assert.include(markdown, VISIBLE_COLUMNS)
      assert.notInclude(markdown, EVERY_COLUMN)
      assert.match(markdown, /## Decisions\s+- Visible columns only\./)
      assert.deepStrictEqual(it.kept(), ["page.text", "page.text"])
      assert.deepStrictEqual(it.state.wrote, [
        [TASK, { _tag: "Replace", ...EDIT }],
        [TASK, { _tag: "Insert", text: ADD.text, after: "## Decisions" }],
      ])
    }).pipe(Effect.scoped),
  )

  it.live("refuse a text that is gone, there twice, or a heading that is not one place", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const key = (id: string, input: Record<string, string>) =>
        Effect.map(refusalOf(it.card(id, TASK, input)), (one) => one.key)
      assert.strictEqual(yield* key("edit_page", { old: "Nowhere", new: "x" }), "write.oldMissing")
      assert.strictEqual(yield* key("edit_page", { old: "the", new: "x" }), "write.oldTwice")
      assert.strictEqual(
        yield* key("add_to_page", { text: "x", after: "Nowhere" }),
        "write.headingMissing",
      )
      assert.strictEqual(yield* key("add_to_page", { text: "  " }), "write.nothing")
      // Ana edits it while the card waits.
      yield* it.card("edit_page", TASK, EDIT)
      yield* it.fake.change((held, now) => pageEdited(held, now))
      assert.strictEqual(
        (yield* refusalOf(it.run("edit_page", TASK, EDIT))).key,
        "write.oldMissing",
      )
      assert.strictEqual(it.state.sent, 0)
    }).pipe(Effect.scoped),
  )

  it.live("notify only whom I named, and say so", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const text = `${userMention(ANA)} and ${userMention(BOB)} asked for it.`
      const plain = yield* it.card("add_to_page", TASK, { text })
      assert.include(factKeys(plain), "write.madePlain")
      assert.notInclude(plain.text ?? "", "user://")
      yield* it.run("add_to_page", TASK, { text })
      const told = yield* it.card("add_to_page", TASK, { text, notify: ["ana"] })
      assert.include(factKeys(told), "write.notifies")
      assert.include(factKeys(told), "write.othersPlain")
      yield* it.run("add_to_page", TASK, { text, notify: ["ana"] })
      const { notified } = yield* worldOf(it)
      assert.deepStrictEqual(
        notified.map(({ who }) => who),
        [`user://${ANA.id}`],
      )
      const stranger = yield* refusalOf(it.card("add_to_page", TASK, { text, notify: ["Zoe"] }))
      assert.strictEqual(stranger.key, "write.unknownPerson")
      const missing = yield* refusalOf(
        it.card("add_to_page", TASK, { text: "Ana asked.", notify: ["Ana"] }),
      )
      assert.strictEqual(missing.key, "write.notMentioned")
      assert.include(missing.reason, `user://${ANA.id}`)
    }).pipe(Effect.scoped),
  )

  it.live("ask which one of several people of one name, by their id, and tell them apart", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const other = { id: BOB.id, name: "ana" }
      it.state.people = [ME, ANA, other]
      const text = `${userMention(ANA)} and ${userMention(other)} asked for it.`
      const which = yield* refusalOf(it.card("add_to_page", TASK, { text, notify: ["Ana"] }))
      assert.strictEqual(which.key, "write.namesakes")
      assert.include(which.reason, `${ANA.id}, ${other.id}`)
      const input = { text, notify: [other.id] }
      const card = yield* it.card("add_to_page", TASK, input)
      const said = JSON.stringify(card.facts)
      assert.include(said, `{"names":"ana (${other.id})"}`)
      assert.include(said, `{"names":"Ana (${ANA.id})","count":1}`)
      yield* it.run("add_to_page", TASK, input)
      const set = { properties: [{ name: "Assignee", values: [ME.id, other.id] }] }
      const both = yield* refusalOf(it.card("set_properties", TASK, { ...set, notify: [other.id] }))
      assert.strictEqual(both.key, "write.tellsOthers")
      const alone = { properties: [{ name: "Assignee", values: [other.id] }] }
      const assigned = yield* it.card("set_properties", TASK, alone)
      assert.strictEqual(facts(assigned)["literal:Assignee"], `Ana (${ANA.id}) → ana (${other.id})`)
      assert.deepStrictEqual(
        (yield* worldOf(it)).notified.map(({ who }) => who),
        [`user://${other.id}`],
      )
    }).pipe(Effect.scoped),
  )

  it.live("say that a page was locked since it was copied, wherever the text goes", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const every = [
        ["add_to_page", { text: "Hello" }],
        ["comment_page", { body: "Hello" }],
        ["edit_page", EDIT],
        ["set_properties", { properties: [{ name: "Status", value: "Done" }] }],
      ] as const
      for (const [id, input] of every) {
        assert.notInclude(factKeys(yield* it.card(id, TASK, input)), "write.locked", id)
      }
      yield* it.fake.change((held) => ({
        ...held,
        pages: held.pages.map((page) => (page.id === TASK ? { ...page, locked: true } : page)),
      }))
      for (const [id, input] of every) {
        assert.include(factKeys(yield* it.card(id, TASK, input)), "write.locked", id)
      }
    }).pipe(Effect.scoped),
  )

  it.live("say that a page is locked, and write it all the same", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const card = yield* it.card("add_to_page", taskId(36), { text: "Hello" })
      assert.include(factKeys(card), "write.locked")
      assert.notInclude(factKeys(yield* it.card("add_to_page", TASK, ADD)), "write.locked")
      yield* it.run("add_to_page", taskId(36), { text: "Hello" })
      assert.deepStrictEqual(it.kept(), ["page.text"])
    }).pipe(Effect.scoped),
  )
})

describe("a write Notion does not answer", () => {
  it.live("is done when the page read again has it, and never sent twice", () =>
    Effect.gen(function* () {
      const it = yield* writing
      for (const as of ["saved", "saved-untold"] as const) {
        const input = { text: `Kept: ${as}.` }
        yield* it.card("add_to_page", TASK, input)
        yield* it.unanswered(as)
        yield* it.run("add_to_page", TASK, input)
      }
      assert.deepStrictEqual(it.kept(), ["page.text", "page.text"])
      assert.strictEqual(it.state.sent, 2)
      assert.strictEqual(it.state.wrote.length, 2)
    }).pipe(Effect.scoped),
  )

  it.live("is unknown when it is not there: said, and left to me", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const every = [
        ["add_to_page", ADD],
        ["edit_page", EDIT],
        ["comment_page", { body: "Hello" }],
        ["set_properties", { properties: [{ name: "Status", value: "Done" }] }],
      ] as const
      for (const [id, input] of every) {
        yield* it.card(id, TASK, input)
        yield* it.unanswered("lost")
        const failed = yield* refusalOf(it.run(id, TASK, input))
        assert.strictEqual(failed.key, "write.unknown", id)
        assert.include(failed.reason, "Do not retry")
      }
      assert.strictEqual(it.state.sent, every.length)
      assert.deepStrictEqual(it.kept(), [])
      assert.deepStrictEqual(it.state.wrote, [])
    }).pipe(Effect.scoped),
  )

  it.live("ends as it must when whoever asked is gone", () =>
    Effect.gen(function* () {
      const it = yield* writing
      yield* it.card("add_to_page", TASK, ADD)
      const leaving = yield* Deferred.make<void>()
      it.state.before = Effect.andThen(Deferred.succeed(leaving, undefined), Effect.sleep(50))
      const asked = yield* Effect.forkChild(it.run("add_to_page", TASK, ADD))
      yield* Deferred.await(leaving)
      yield* Fiber.interrupt(asked)
      // The next write of the page waits for that one.
      it.state.before = Effect.void
      yield* done(it, "add_to_page", TASK, { text: "Next." })
      assert.strictEqual(it.state.wrote.length, 2)
      assert.deepStrictEqual(it.kept(), ["page.text", "page.text"])
    }).pipe(Effect.scoped),
  )

  it.live("never leaves once whoever asked is gone before it could", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const reading = yield* Deferred.make<void>()
      yield* it.card("add_to_page", TASK, ADD)
      it.state.reading = Effect.andThen(Deferred.succeed(reading, undefined), Effect.sleep(50))
      const first = yield* Effect.forkChild(it.run("add_to_page", TASK, ADD))
      yield* Deferred.await(reading)
      // This one waits for the first: neither leaves.
      const second = yield* Effect.forkChild(it.run("add_to_page", TASK, ADD))
      yield* Effect.sleep(10)
      yield* Fiber.interrupt(second)
      yield* Fiber.interrupt(first)
      it.state.reading = Effect.void
      yield* done(it, "add_to_page", TASK, { text: "Next." })
      assert.strictEqual(it.state.sent, 1)
      assert.strictEqual(it.state.wrote.length, 1)
    }).pipe(Effect.scoped),
  )

  it.live("is in doubt when the vault was cut once it had left, never when it was locked", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const note = { title: "A note", text: "" }
      yield* it.card("add_to_page", TASK, ADD)
      yield* it.card("create_page", null, note)
      const every = [
        ["add_to_page", TASK, ADD],
        ["create_page", null, note],
      ] as const
      for (const [id, page, input] of every) {
        it.state.fails = refusedByVault(true)
        assert.strictEqual((yield* refusalOf(it.run(id, page, input))).key, "write.unknown", id)
        it.state.fails = refusedByVault(false)
        assert.strictEqual((yield* refusalOf(it.run(id, page, input))).key, "write.failed", id)
      }
    }).pipe(Effect.scoped),
  )

  it.live("finds a comment and a property that were kept", () =>
    Effect.gen(function* () {
      const it = yield* writing
      yield* it.card("comment_page", TASK, { body: "Hello" })
      yield* it.unanswered("saved-untold")
      yield* it.run("comment_page", TASK, { body: "Hello" })
      const input = { properties: [{ name: "Status", value: "Done" }] }
      yield* it.card("set_properties", TASK, input)
      yield* it.unanswered("saved-untold")
      yield* it.run("set_properties", TASK, input)
      assert.deepStrictEqual(it.kept(), ["comment.create", "page.properties"])
    }).pipe(Effect.scoped),
  )

  it.live("says why Notion or the vault did not take it, and nothing is in doubt", () =>
    Effect.gen(function* () {
      const it = yield* writing
      yield* it.card("add_to_page", TASK, ADD)
      const every = [
        ["refused", "write.refused"],
        ["forbidden", "write.forbidden"],
        ["missing", "state.notFound"],
        ["limited", "write.limited"],
        ["secret", "write.failed"],
      ] as const
      for (const [reason, key] of every) {
        it.state.fails = refusedAs(reason)
        assert.strictEqual((yield* refusalOf(it.run("add_to_page", TASK, ADD))).key, key)
      }
      it.state.fails = refusedAs("failed", 400)
      assert.strictEqual((yield* refusalOf(it.run("add_to_page", TASK, ADD))).key, "write.failed")
      // Down before it leaves: nothing is sent at all.
      it.state.fails = null
      yield* it.fake.change((held) => ({ ...held, down: true }))
      assert.strictEqual((yield* refusalOf(it.run("add_to_page", TASK, ADD))).key, "write.unread")
      assert.strictEqual(it.state.sent, 0)
    }).pipe(Effect.scoped),
  )
})

describe("set_properties", () => {
  const set = (...properties: ReadonlyArray<Readonly<Record<string, string | string[]>>>) => ({
    properties: properties.map((one) => ({ ...one })),
  })

  it.live("shows each value now and next, silent unless I named someone", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const input = set({ name: "status", value: "Done" }, { name: "Estimate", value: "3" })
      const card = yield* it.card("set_properties", TASK, input)
      assert.strictEqual(facts(card)["literal:Status"], "In progress → Done")
      assert.include(factKeys(card), "write.automations")
      yield* it.run("set_properties", TASK, input)
      const page = yield* it.page(TASK)
      assert.strictEqual(page.properties[TASKS.status], "Done")
      assert.strictEqual(page.properties[TASKS.estimate], 3)
      assert.deepStrictEqual(it.state.wrote, [[TASK, { _tag: "Status", status: "Done" }]])
      const quietly = set({ name: "Assignee", values: ["Bob"] })
      yield* done(it, "set_properties", TASK, quietly)
      assert.deepStrictEqual((yield* worldOf(it)).notified, [])
      const both = set({ name: "Assignee", values: ["Bob", "Ana"] })
      yield* done(it, "set_properties", TASK, { ...both, notify: ["Ana"] })
      assert.deepStrictEqual(
        (yield* worldOf(it)).notified.map(({ who }) => who),
        [`user://${ANA.id}`],
      )
    }).pipe(Effect.scoped),
  )

  it.live("tells a status of its own on a row the view leaves out too", () =>
    Effect.gen(function* () {
      const it = yield* writing
      it.state.outOfView.add(TASK)
      yield* done(it, "set_properties", TASK, set({ name: "Status", value: "Done" }))
      assert.deepStrictEqual(it.state.wrote, [[TASK, { _tag: "Status", status: "Done" }]])
    }).pipe(Effect.scoped),
  )

  it.live("refuses a value that moved since the card", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const input = set({ name: "Status", value: "Done" })
      yield* it.card("set_properties", TASK, input)
      yield* it.fake.change((held, now) => statusMoved(held, now))
      const moved = yield* refusalOf(it.run("set_properties", TASK, input))
      assert.strictEqual(moved.key, "write.moved")
      assert.strictEqual(it.state.sent, 0)
    }).pipe(Effect.scoped),
  )

  it.live(
    "refuses a list given in part, an unknown property or option, and one it cannot write",
    () =>
      Effect.gen(function* () {
        const it = yield* writing
        const key = (page: string, input: ReturnType<typeof set>) =>
          Effect.map(refusalOf(it.card("set_properties", page, input)), (one) => one.key)
        assert.strictEqual(
          yield* key(taskId(34), set({ name: "Related", values: [TASK] })),
          "write.partialList",
        )
        const mood = yield* refusalOf(
          it.card("set_properties", TASK, set({ name: "Mood", value: "Good" })),
        )
        assert.strictEqual(mood.key, "write.unknownProperty")
        // Names the team wrote: data for Claude, in a fence of their own.
        assert.match(mood.reason, /written by others[^\n]*\n(`{3,})\n[\s\S]*Status\n[\s\S]*\n\1\n/)
        const someday = yield* refusalOf(
          it.card("set_properties", TASK, set({ name: "Status", value: "Someday" })),
        )
        assert.strictEqual(someday.key, "write.unknownOption")
        assert.match(someday.reason, /\n(`{3,})\n[\s\S]*Done\n[\s\S]*\1\n Nothing was written/)
        assert.strictEqual(
          yield* key(TASK, set({ name: "ID", value: "4" })),
          "write.readOnlyProperty",
        )
        assert.strictEqual(
          yield* key(TASK, set({ name: "Status", value: "In progress" })),
          "write.nothing",
        )
        assert.strictEqual(it.state.sent, 0)
      }).pipe(Effect.scoped),
  )
})

describe("comment_page", () => {
  it.live("answers an open thread of the page, and no other", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const [first] = (yield* it.page(TASK)).comments
      const input = { body: "Only the visible ones.", discussion: first?.discussion ?? "" }
      const card = yield* it.card("comment_page", TASK, input)
      assert.include(factKeys(card), "write.where.thread")
      yield* it.run("comment_page", TASK, input)
      const last = (yield* it.page(TASK)).comments.at(-1)
      assert.strictEqual(last?.discussion, first?.discussion)
      const other = yield* refusalOf(
        it.card("comment_page", TASK, { body: "Hello", discussion: taskId(33) }),
      )
      assert.strictEqual(other.key, "write.threadMissing")
    }).pipe(Effect.scoped),
  )
})

describe("create_page", () => {
  const NOTE = { title: "The export skips the archived rows", text: "Seen in TASK-31." }

  it.live("without `in` is a note, with a line about what it is about", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const input = { ...NOTE, about: { kind: "gitlab.merge_request", id: "42", label: "api!42" } }
      const card = yield* it.card("create_page", null, input)
      assert.include(factKeys(card), "operation.create.note")
      assert.include(card.text ?? "", "About [api!42](https://gitlab.example.com/42)")
      const outputs = yield* it.run("create_page", null, input)
      const page = outputs.page as { readonly kind: string; readonly id: string }
      assert.strictEqual(page.kind, PAGE_KIND)
      const made = yield* it.page(page.id)
      assert.strictEqual(made.source, NOTES.source)
      assert.strictEqual(made.title, NOTE.title)
      it.state.follows = it.state.follows.filter(({ id }) => id !== "notes")
      const none = yield* refusalOf(it.card("create_page", null, NOTE))
      assert.strictEqual(none.key, "write.noNotes")
    }).pipe(Effect.scoped),
  )

  it.live("goes in a followed database by its name, or under a shown page, and nowhere else", () =>
    Effect.gen(function* () {
      const it = yield* writing
      const row = {
        ...NOTE,
        in: "sprint board",
        properties: [{ name: "Priority", value: "High" }],
      }
      const outputs = yield* done(it, "create_page", null, row)
      const made = yield* it.page((outputs.page as { readonly id: string }).id)
      assert.strictEqual(made.source, TASKS.source)
      yield* done(it, "create_page", null, { ...NOTE, in: "TASK-31" })
      assert.deepStrictEqual(
        it.state.wrote.map(([page, { _tag }]) => [page, _tag]),
        [[TASK, "Insert"]],
      )
      for (const place of ["Customer requests", addressOf(LOGIN_NEED.id), "TASK-99"]) {
        const bad = yield* refusalOf(it.card("create_page", null, { ...NOTE, in: place }))
        assert.strictEqual(bad.key, "write.badPlace", place)
      }
      assert.strictEqual(
        (yield* refusalOf(it.card("create_page", null, { title: "  " }))).key,
        "write.noTitle",
      )
    }).pipe(Effect.scoped),
  )

  it.live("is unknown at once without a sure answer; a 503 that names the page is sure", () =>
    Effect.gen(function* () {
      const it = yield* writing
      yield* it.card("create_page", null, NOTE)
      yield* it.unanswered("saved")
      const outputs = yield* it.run("create_page", null, NOTE)
      assert.isString((outputs.page as { readonly id: string }).id)
      yield* it.unanswered("saved-untold")
      assert.strictEqual((yield* refusalOf(it.run("create_page", null, NOTE))).key, "write.unknown")
      assert.strictEqual(it.state.sent, 2)
    }).pipe(Effect.scoped),
  )
})

// ——— In the app ———

/** The entries of a conversation up to the end of its `turns`-th turn, one line each. */
const conversation = <E, R>(watch: Stream.Stream<SessionEntry, E, R>, turns = 1) => {
  let finished = 0
  return watch.pipe(
    Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turns),
    Stream.map(({ event }) => JSON.stringify(event)),
    Stream.runCollect,
    Effect.map((entries) => [...entries].join("\n")),
    Effect.timeout("20 seconds"),
  )
}

const waitingOn = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    )
    const [request] = all.find((one) => one.id === id)?.pending ?? []
    if (request === undefined) return yield* Effect.die("The session asks nothing.")
    return request
  })

describe("the operations of the page kind, in the app", () => {
  it.live(
    "are five writes for Claude, and no function",
    () =>
      Effect.gen(function* () {
        const { core } = yield* connected(false)
        const snapshot = yield* until(
          core.WatchCatalog(),
          (it: CatalogSnapshot) =>
            it.operations.filter((one) => one.plugin === "notion").length === 5,
        )
        assert.deepStrictEqual(
          snapshot.operations
            .filter((one) => one.plugin === "notion")
            .map((one) => [one.id, one.kind, one.effect])
            .sort(),
          ["add_to_page", "comment_page", "create_page", "edit_page", "set_properties"].map(
            (id) => [`notion.${id}`, PAGE_KIND, "write"],
          ),
        )
        assert.deepStrictEqual(
          snapshot.functions.filter((one) => one.plugin === "notion"),
          [],
        )
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "ask with the exact text at every call; nothing leaves on my no, once on my yes",
    () =>
      Effect.gen(function* () {
        const { fake, core } = yield* connected(true)
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: PLUGIN,
          permissionMode: "auto",
          tools: ["notion_add_to_page", "notion_set_properties"],
        })
        const text = `call notion_add_to_page ${JSON.stringify({ target: "TASK-31", ...ADD })}`
        yield* core.SendToSession({ id, text })
        const first = yield* waitingOn(id)
        assert.strictEqual(first.preview?.text, ADD.text)
        yield* core.AnswerPermission({
          id,
          requestId: first.id,
          decision: new Deny({ reason: "" }),
        })
        yield* conversation(core.WatchSession({ id }))
        assert.deepStrictEqual(fake.writes, [])

        yield* core.SendToSession({ id, text })
        const again = yield* waitingOn(id)
        yield* core.AnswerPermission({
          id,
          requestId: again.id,
          decision: new Allow({ always: true }),
        })
        yield* conversation(core.WatchSession({ id }), 2)
        assert.deepStrictEqual(
          fake.writes.map(({ kind }) => kind),
          ["page.text"],
        )

        // The values survive the way from the model to the card.
        yield* core.SendToSession({
          id,
          text: `call notion_set_properties ${JSON.stringify({
            target: "TASK-31",
            properties: [{ name: "Status", value: "Done" }],
          })}`,
        })
        const set = yield* waitingOn(id)
        assert.include(JSON.stringify(set.preview?.facts), "In progress → Done")
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )
})
