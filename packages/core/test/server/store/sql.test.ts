import { isTextKey, literal } from "@daive/sdk/contracts"
import { defineStore, ref, STORE_FIELD_PATTERN, STORE_NAME_PATTERN } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { checkStore, type StoreSchema } from "../../../src/server/store/domain/schema.ts"
import {
  countStatement,
  dropIndexStatement,
  indexNameOf,
  indexPrefixOf,
  indexStatements,
  type RowQuery,
  rowsStatement,
} from "../../../src/server/store/domain/sql.ts"

const schemaOf = (): StoreSchema => {
  const checked = checkStore(
    defineStore({
      kinds: {
        project: { id: "number", fields: { path: "string" }, indexes: ["path"] },
        merge_request: {
          id: "string",
          fields: {
            project: ref("project"),
            state: "string",
            draft: "boolean",
            labels: "string[]",
          },
          indexes: ["project", "state", "labels"],
        },
        pipeline: {
          id: "number",
          fields: { mergeRequest: ref("merge_request", { owner: true }), status: "string" },
        },
      },
      sources: { mine: { label: literal("Mine"), kinds: ["merge_request", "project"] } },
    }),
    { name: STORE_NAME_PATTERN, field: STORE_FIELD_PATTERN },
  )
  if (checked._tag === "Refused") throw new Error("The declaration of the test is refused.")
  return checked.schema
}

const SCHEMA = schemaOf()

const statement = (query: RowQuery) => {
  const built = rowsStatement("my-forge", SCHEMA, query)
  if (built._tag === "Refused") throw new Error(JSON.stringify(built.problem))
  return { sql: built.sql, params: built.params }
}

describe("the indexes of a kind", () => {
  it("are one partial index per indexed scalar or reference, none for a list of texts", () => {
    const kind = SCHEMA.kinds.get("merge_request")
    assert.isDefined(kind)
    if (kind === undefined) return
    assert.deepStrictEqual(indexStatements("my-forge", kind), [
      `CREATE INDEX IF NOT EXISTS "ix/my-forge/merge_request/project" ON entities(json_extract(data, '$.project')) WHERE store = 'my-forge' AND kind = 'merge_request'`,
      `CREATE INDEX IF NOT EXISTS "ix/my-forge/merge_request/state" ON entities(json_extract(data, '$.state')) WHERE store = 'my-forge' AND kind = 'merge_request'`,
    ])
  })

  it("are named so that no store's prefix starts another's", () => {
    assert.strictEqual(indexNameOf("forge", "note", "state"), "ix/forge/note/state")
    assert.isFalse(indexNameOf("forge-two", "note", "state").startsWith(indexPrefixOf("forge")))
    assert.strictEqual(
      dropIndexStatement("ix/forge/note/state"),
      `DROP INDEX IF EXISTS "ix/forge/note/state"`,
    )
    assert.throws(() => dropIndexStatement(`ix/forge"; DROP TABLE entities; --`))
    assert.throws(() => dropIndexStatement("entities_owner"))
  })

  it("never writes a name no declaration allows into a statement", () => {
    const kind = SCHEMA.kinds.get("project")
    assert.isDefined(kind)
    if (kind === undefined) return
    assert.throws(() => indexStatements("forge' OR 1=1 --", kind))
    assert.throws(() =>
      indexStatements("forge", { ...kind, fields: { "a') --": "string" }, indexes: ["a') --"] }),
    )
  })
})

describe("the statement of a query", () => {
  it("names the store and the kind as texts, so that the kind's indexes apply", () => {
    assert.deepStrictEqual(statement({ kind: "merge_request" }), {
      sql: "SELECT id, data, fetched_at FROM entities WHERE store = 'my-forge' AND kind = 'merge_request'",
      params: [],
    })
  })

  it("compares a field as its index reads it, and binds every value", () => {
    const built = statement({
      kind: "merge_request",
      where: { state: "opened", draft: true, project: "12", labels: "ready" },
    })
    assert.include(built.sql, "json_extract(data, '$.state') = ?")
    assert.include(built.sql, "json_extract(data, '$.draft') = ?")
    assert.include(built.sql, "json_extract(data, '$.project') = ?")
    assert.include(built.sql, "json_each(entities.data, '$.labels')")
    // A boolean reads as 1; a reference as the id of the kind it names (a number here).
    assert.deepStrictEqual(built.params, ["opened", 1, 12, "ready"])
    assert.notInclude(built.sql, "opened")
  })

  it("narrows to an instance through the row itself, or through its owner when it is owned", () => {
    const source = { name: "mine", key: "me" }
    const top = statement({ kind: "merge_request", source })
    assert.include(top.sql, "held.kind = entities.kind AND held.id = entities.id")
    assert.deepStrictEqual(top.params, ["mine", "me"])
    const owned = statement({ kind: "pipeline", source })
    assert.include(owned.sql, "held.kind = entities.owner_kind AND held.id = entities.owner_id")
  })

  it("narrows to what any instance of a source holds, when none is named", () => {
    const built = statement({ kind: "merge_request", source: { name: "mine" } })
    assert.notInclude(built.sql, "held.key")
    assert.deepStrictEqual(built.params, ["mine"])
  })

  it("cuts the rows by id, after their narrowing, and never a count", () => {
    const query = { kind: "merge_request", where: { state: "opened" }, limit: 5 }
    const built = statement(query)
    assert.isTrue(built.sql.endsWith("ORDER BY id LIMIT ?"))
    assert.deepStrictEqual(built.params, ["opened", 5])
    const counted = countStatement("my-forge", SCHEMA, query)
    assert.notInclude(counted._tag === "Statement" ? counted.sql : "LIMIT", "LIMIT")
  })

  it("narrows to the rows a row owns, its id as text", () => {
    const built = statement({ kind: "pipeline", owner: { kind: "merge_request", id: 12 } })
    assert.include(built.sql, "owner_kind = ? AND owner_id = ?")
    assert.deepStrictEqual(built.params, ["merge_request", "12"])
  })

  it("counts with the same narrowing", () => {
    const built = countStatement("my-forge", SCHEMA, {
      kind: "merge_request",
      where: { state: "opened" },
    })
    assert.strictEqual(built._tag, "Statement")
    if (built._tag !== "Statement") return
    assert.strictEqual(
      built.sql,
      "SELECT count(*) AS total FROM entities WHERE store = 'my-forge' AND kind = 'merge_request' AND json_extract(data, '$.state') = ?",
    )
  })

  it("refuses a kind or a field that is not declared, in a sentence", () => {
    const keyOf = (query: RowQuery) => {
      const built = rowsStatement("my-forge", SCHEMA, query)
      return built._tag === "Refused" && isTextKey(built.problem) ? built.problem.key : null
    }
    assert.strictEqual(keyOf({ kind: "note" }), "core.store.undeclaredKind")
    assert.strictEqual(
      keyOf({ kind: "merge_request", where: { title: "A" } }),
      "core.store.undeclaredField",
    )
    assert.strictEqual(
      keyOf({ kind: "merge_request", where: { toString: "A" } }),
      "core.store.undeclaredField",
    )
  })
})
