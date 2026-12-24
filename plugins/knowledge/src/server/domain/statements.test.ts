import { assert, describe, it } from "@effect/vitest"
import { CONTRADICTS } from "../../shared/index.ts"
import { STATEMENTS, type WriteParams } from "./statements.ts"

const NOTHING: WriteParams = {
  base: "shop",
  seen: [],
  links: [],
  cut: [],
  gone: [],
  things: [],
  relations: [],
}
const writeOf = (more: Partial<WriteParams>) => STATEMENTS.write.cypher({ ...NOTHING, ...more })
const typed = (type: string, was: string | null = null) => ({ key: "k", was, type, set: {} })

describe("the statements", () => {
  it("each start with their own name", () => {
    const names = Object.values(STATEMENTS).map(({ name }) => name)
    assert.strictEqual(new Set(names).size, names.length)
    assert.isTrue(STATEMENTS.things.cypher({ keys: [] }).startsWith("/* daive:things */"))
  })

  it("write the names of an ontology, and leave aside any other", () => {
    const text = writeOf({
      things: [typed("Pitfall", "Service"), typed("X`) DETACH DELETE n //"), typed("DaiveThing")],
      relations: [
        { id: "r", name: CONTRADICTS, from: "a", to: "b", set: {} },
        { id: "s", name: "A]->() //", from: "a", to: "b", set: {} },
      ],
    })
    assert.include(text, "REMOVE n:`Service`")
    assert.include(text, "SET n:`Pitfall`")
    assert.include(text, `CREATE (a)-[r:\`${CONTRADICTS}\`]->(b)`)
    assert.notInclude(text, "DETACH")
    assert.notInclude(text, "A]->")
    assert.notInclude(text, "n:`DaiveThing`")
  })

  it("hold no value: what is written goes in the parameters", () => {
    const text = writeOf({
      things: [{ ...typed("Pitfall"), key: "shop/secret-key", set: { title: "A secret title" } }],
    })
    assert.notInclude(text, "secret")
  })

  it("rename nothing to a name no ontology may hold", () => {
    assert.throws(() =>
      STATEMENTS.rename.cypher({
        base: "shop",
        types: [{ from: "Pitfall", to: "X`)" }],
        relations: [],
      }),
    )
  })
})
