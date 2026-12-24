import { existsSync, readFileSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { draftLabelOf, newDraftId, type SessionSummary } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, SubscriptionRef } from "effect"
import { ontologyText, readOntology } from "../src/server/application/agent/document.ts"
import { ONTOLOGY_REFERENCE } from "../src/server/application/agent/reference.ts"
import { AUTHOR_TOOLS, KnowledgePlugin } from "../src/shared/index.ts"
import { firstOf, issue, makeWorld, ONTOLOGY } from "./agentFakes.ts"

const ID = newDraftId(1_800_000_000_000, 0.5)

describe("the draft of the ontology", () => {
  it.live("is one at a time, written with Claude, and gone once saved", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld
      const { handlers, afterSave } = yield* world.start
      const made = yield* handlers.CreateDraft({ id: ID, document: ONTOLOGY })
      const other = newDraftId(1_800_000_000_001, 0.1)
      const again = yield* handlers.CreateDraft({ id: other, document: ONTOLOGY })
      assert.strictEqual(again.id, made.id)
      assert.strictEqual(yield* firstOf(handlers.WatchDrafts()), made.id)
      // The digest of the ontology it was made from, which the editor compares with that of now.
      assert.deepInclude(yield* firstOf(handlers.WatchDraft({ id: ID })), { from: "d" })

      const written = yield* handlers.WriteDraft({
        id: ID,
        document: { ...ONTOLOGY, relations: [] },
        base: made.state.digest,
      })
      assert.deepStrictEqual(written.document?.relations, [])
      assert.isDefined(
        yield* Effect.flip(
          handlers.WriteDraft({ id: ID, document: ONTOLOGY, base: made.state.digest }),
        ),
        "the file changed since",
      )

      const { session } = yield* handlers.OpenAuthor({ draft: ID, title: "My ontology" })
      const [spec] = world.opened
      assert.strictEqual(spec?.cwd, dirname(made.state.file))
      assert.deepStrictEqual(
        spec?.daiveTools,
        AUTHOR_TOOLS.map((name) => KnowledgePlugin.tools[name].fullName),
      )

      yield* afterSave(null)
      assert.isTrue(existsSync(made.state.file))
      yield* afterSave(ID)
      assert.deepStrictEqual(world.closed, [session])
      assert.isFalse(existsSync(made.state.file))
      assert.deepStrictEqual(yield* firstOf(handlers.WatchDraft({ id: ID })), {
        _tag: "Gone",
        saved: true,
      })
      yield* afterSave(ID)
    }),
  )

  it.live("thrown away, it was not saved", () =>
    Effect.gen(function* () {
      const { handlers } = yield* (yield* makeWorld).start
      yield* handlers.CreateDraft({ id: ID, document: ONTOLOGY })
      yield* handlers.DiscardDraft({ id: ID })
      assert.deepStrictEqual(yield* firstOf(handlers.WatchDraft({ id: ID })), {
        _tag: "Gone",
        saved: false,
      })
    }),
  )

  it.live("is checked by its author, by place, and by nobody else", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld
      const { handlers } = yield* world.start
      const origin = {
        plugin: "knowledge",
        kind: "ontology",
        label: draftLabelOf(ID),
      } as SessionSummary["origin"]
      yield* handlers.CreateDraft({
        id: ID,
        document: { ...ONTOLOGY, types: ONTOLOGY.types.slice(0, 2) },
      })
      const { answer } = yield* world.call("check_ontology", {}, { origin })
      assert.include(JSON.stringify(answer), "relations.0.from: There is no type Issue.")
      assert.isDefined(yield* Effect.flip(world.call("check_ontology", {})))

      world.targets.set("tracker.issue:1", issue("1", { outside: true }))
      const kinds = yield* world.call("list_kinds", {}, { origin })
      assert.include(String(kinds.answer), '"kind":"tracker.issue"')
      assert.include(String(kinds.answer), "shop, Private")
      assert.isTrue(kinds.outside)
    }),
  )
})

describe("the ontology's file", () => {
  it("reads back what it writes, and says why it does not read", () => {
    const text = ontologyText(ONTOLOGY)
    assert.deepStrictEqual(readOntology(text, "f").document, ONTOLOGY)
    const broken = readOntology("{", "f")
    assert.isNull(broken.document)
    assert.strictEqual(broken.issues.length, 1)
  })

  it("is told to Claude with an example that has no problem", () => {
    const line = ONTOLOGY_REFERENCE.split("\n").find((one) => one.startsWith("Example: ")) ?? ""
    const read = readOntology(line.slice("Example: ".length), "f")
    assert.isNotNull(read.document)
    assert.deepStrictEqual(read.issues, [])
  })
})

describe("what Dave and every session get", () => {
  it.live("the ontology as a craft, listed once its file is there", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld
      yield* world.start
      const [craft] = world.crafts
      assert.isDefined(craft)
      if (craft === undefined || !("folder" in craft)) return
      const { file } = yield* SubscriptionRef.get(world.ontology)
      assert.strictEqual(join(craft.folder, craft.files), file)
      assert.deepStrictEqual(
        (yield* craft.list).map(({ name, problems }) => [name, problems]),
        [["ontology", []]],
      )
      yield* Effect.promise(async () => {
        await mkdir(craft.folder, { recursive: true })
        await writeFile(file, "{}")
      })
      yield* craft.remove("ontology")
      assert.isFalse(existsSync(file))
      yield* SubscriptionRef.update(world.ontology, (state) => ({ ...state, digest: null }))
      assert.deepStrictEqual(yield* craft.list, [])
      const unreadable = readOntology("{", file).issues
      yield* SubscriptionRef.update(world.ontology, (state) => ({ ...state, issues: unreadable }))
      assert.strictEqual((yield* craft.list)[0]?.problems.length, 1)
    }),
  )

  it.live("a skill that names only tools every session has", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld
      yield* world.start
      assert.deepStrictEqual(world.skills, ["claude"])
      const folder = join(import.meta.dirname, "..", "claude")
      assert.isString(
        JSON.parse(readFileSync(join(folder, ".claude-plugin/plugin.json"), "utf8")).name,
      )
      const skill = readFileSync(join(folder, "skills/knowledge/SKILL.md"), "utf8")
      const named = new Set(
        [...skill.matchAll(/mcp__daive__(knowledge_[a-z_]+)/g)].map(([, name]) => name),
      )
      for (const name of named) {
        const tool = [...world.tools].find(([key]) => `knowledge_${key}` === name)
        assert.isTrue(tool?.[1].everywhere, name)
      }
      assert.strictEqual(named.size, 5)
    }),
  )
})
