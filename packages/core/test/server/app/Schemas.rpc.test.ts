import {
  issueText,
  literal,
  newDraftId,
  type SchemaDocument,
  type SchemaEntry,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { SCHEMA_REQUEST } from "../../../src/server/sessions/adapters/scripted/conversations/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { conversation, eventually, first, keyOf } from "../../helpers.ts"

// The folder of the schemas is watched, on a machine that may be busy.
vi.setConfig({ testTimeout: 30_000 })

const FINDING: SchemaDocument = {
  version: 1,
  name: "finding",
  label: "Finding",
  description: "One problem found in a review.",
  schema: {
    record: { file: "path", severity: { choice: ["minor", "major"] } },
    required: ["file"],
  },
}

const codes = (entry: SchemaEntry) => entry.issues.map((one) => keyOf(issueText(one)))

const setup = Effect.gen(function* () {
  const { schemas: folder } = yield* Home
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const client = yield* coreClient
  return { client, fs, folder, fileOf: (name: string) => path.join(folder, `${name}.json`) }
})

describe("my schemas", () => {
  it.live("are files of the project, which the catalog lists", () =>
    Effect.gen(function* () {
      const { client, fs, folder, fileOf } = yield* setup
      assert.isFalse(yield* fs.exists(folder))
      const saved = yield* client.SaveSchema({ document: FINDING, previous: null, base: null })
      assert.strictEqual(saved.file, fileOf("finding"))
      // Always a JSON Schema in the file, though the short notation could say it.
      assert.deepNestedInclude(JSON.parse(yield* fs.readFileString(saved.file)), {
        name: "finding",
        "schema.type": "object",
      })
      const catalog = yield* first(client.WatchCatalog(), (one) => one.schemas.length > 0)
      assert.deepStrictEqual(catalog.schemas, [
        {
          name: "schemas.finding",
          plugin: "core",
          label: literal("Finding"),
          description: FINDING.description,
          type: FINDING.schema,
          mine: true,
          href: "/settings/schemas/mine/finding",
        },
      ])

      yield* client.DeleteSchema({ name: "finding" })
      assert.isFalse(yield* fs.exists(saved.file))
      yield* first(client.WatchCatalog(), (one) => one.schemas.length === 0)
    }).pipe(Effect.scoped, Effect.provide([TestApp(), NodeServices.layer])),
  )

  it.live("are renamed, and never saved over a change, another one, or with a problem", () =>
    Effect.gen(function* () {
      const { client, fs, fileOf } = yield* setup
      const save = (
        document: SchemaDocument,
        previous: string | null = null,
        base: string | null = null,
      ) => client.SaveSchema({ document, previous, base })
      const one = yield* save(FINDING)
      yield* save({ ...FINDING, name: "other" })

      const taken = yield* Effect.flip(save({ ...FINDING, name: "other" }, "finding"))
      assert.strictEqual(keyOf(taken), "core.schemas.refused.invalid")
      const nameless = yield* Effect.flip(save({ ...FINDING, name: "Not a name" }))
      assert.strictEqual(keyOf(nameless), "core.schemas.refused.invalid")

      const renamed = yield* save({ ...FINDING, name: "problem" }, "finding", one.digest)
      assert.isFalse(yield* fs.exists(fileOf("finding")))
      yield* fs.writeFileString(
        renamed.file,
        (yield* fs.readFileString(renamed.file)).replace("One problem", "A problem"),
      )
      const changed = yield* Effect.flip(save(FINDING, "problem", renamed.digest))
      assert.strictEqual(keyOf(changed), "core.schemas.refused.changed")
    }).pipe(Effect.scoped, Effect.provide([TestApp(), NodeServices.layer])),
  )

  it.live(
    "edited by hand, are read again; one that does not read is listed and left as it is",
    () =>
      Effect.gen(function* () {
        const { client, fs, folder, fileOf } = yield* setup
        yield* fs.makeDirectory(folder, { recursive: true })
        yield* fs.writeFileString(fileOf("broken"), "{ not json")
        yield* fs.writeFileString(
          fileOf("misnamed"),
          JSON.stringify({
            version: 1,
            name: "finding",
            label: "Finding",
            description: "",
            schema: { type: "array", items: { type: "string" } },
          }),
        )
        const entries = yield* first(client.WatchSchemas(), (all) => all.length === 2)
        assert.deepStrictEqual(entries.map(codes), [
          ["core.schemas.issue.unreadable"],
          ["core.schemas.issue.nameFile"],
        ])
        const over = yield* Effect.flip(
          client.SaveSchema({
            document: { ...FINDING, name: "broken" },
            previous: "broken",
            base: null,
          }),
        )
        assert.strictEqual(keyOf(over), "core.schemas.refused.unreadable")
        assert.strictEqual(yield* fs.readFileString(fileOf("broken")), "{ not json")
      }).pipe(Effect.scoped, Effect.provide([TestApp(), NodeServices.layer])),
  )
})

describe("a new schema", () => {
  it.live("is a draft Claude writes with me, whose conversation follows it once saved", () =>
    Effect.gen(function* () {
      const { client } = yield* setup
      const id = newDraftId(1, 0.5)
      yield* client.CreateSchemaDraft({
        id,
        document: { ...FINDING, name: "", label: "", description: "" },
        origin: null,
      })
      const { session } = yield* client.OpenSchemaAuthor({ about: { _tag: "Draft", id } })
      yield* client.SendToSession({ id: session, text: `${SCHEMA_REQUEST}, please.` })
      const said = yield* conversation(client.WatchSession({ id: session }))
      assert.isTrue(said.at(-2)?.startsWith("AssistantText: Here it is"), said.join("\n"))

      const draft = yield* first(
        client.WatchSchemaDraft({ id }),
        (state) => state._tag === "Draft" && state.entry.name === "review_finding",
      )
      assert(draft._tag === "Draft" && draft.entry.document !== null)
      assert.deepStrictEqual(draft.entry.issues, [])

      const saved = yield* client.PromoteSchemaDraft({ id, document: draft.entry.document })
      assert.strictEqual(saved.name, "review_finding")
      const sessions = yield* eventually(
        first(client.WatchSessions()),
        (all) => all[0]?.origin?.label === "review_finding",
      )
      assert.strictEqual(sessions[0]?.origin?.href, "/settings/schemas/mine/review_finding")
      assert.deepStrictEqual(yield* first(client.WatchSchemaDrafts()), [])

      // Renamed from the editor: its conversation follows the file.
      yield* client.SaveSchema({
        document: { ...draft.entry.document, name: "remark" },
        previous: "review_finding",
        base: saved.digest,
      })
      const again = yield* client.OpenSchemaAuthor({ about: { _tag: "Schema", name: "remark" } })
      assert.strictEqual(again.session, session)
    }).pipe(Effect.scoped, Effect.provide([TestApp(), NodeServices.layer])),
  )
})
