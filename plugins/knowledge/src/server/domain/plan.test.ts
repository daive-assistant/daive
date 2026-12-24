import { assert, describe, it } from "@effect/vitest"
import type { Ontology } from "../../shared/index.ts"
import type { Changes } from "../ports.ts"
import { type Asked, planWrite } from "./plan.ts"
import type { Held } from "./record.ts"

const ONTOLOGY: Ontology = {
  version: 1,
  base: "shop",
  types: [
    { name: "Service", description: "A program." },
    { name: "Issue", description: "An issue.", from: ["tracker.issue"] },
  ],
  relations: [{ name: "ABOUT", description: "About it.", from: ["Issue"], to: ["Service"] }],
}
const SERVICE: Held = { id: "s", type: "Service", props: { title: "Payment", daive_at: 3 } }
const THING = {
  id: null,
  as: null,
  type: "Service",
  title: "Mailer",
  text: null,
  summary: null,
  fields: {},
  quote: null,
}

const plan = (changes: Partial<Changes>, more: Partial<Asked> = {}) =>
  planWrite({
    ontology: ONTOLOGY,
    stamp: {
      writing: { by: "claude", session: "s1", source: null, trust: "own" },
      at: 9,
      batch: "b",
    },
    changes: { things: [], relations: [], summaries: [], targets: [], remove: [], ...changes },
    held: new Map([["s", SERVICE]]),
    edges: [],
    copies: new Map(),
    newIds: { things: ["n0", "n1"], relations: ["r0", "r1"] },
    ...more,
  })
const placesOf = (changes: Partial<Changes>) => {
  const planned = plan(changes)
  return "issues" in planned ? planned.issues.map(({ at }) => at) : []
}

describe("what a write is refused for", () => {
  it("is said at the place of each problem, all at once", () => {
    const issue = { kind: "tracker.issue", id: "7" }
    assert.deepStrictEqual(
      placesOf({
        things: [
          { ...THING, as: "$1" },
          { ...THING, as: "$1" },
          { ...THING, id: "gone" },
        ],
        summaries: [
          { of: { id: "s" }, summary: "Of a thing of mine" },
          { of: { ref: issue }, summary: "Of a target nobody shows" },
        ],
        relations: [{ name: "ABOUT", from: { as: "$9" }, to: { id: "s" }, quote: null }],
        remove: ["nobody"],
      }).toSorted(),
      [
        "relations.0.from",
        "remove.0",
        "summaries.0.of",
        "summaries.1.of",
        "things.1.as",
        "things.2.id",
      ],
    )
  })

  it("holds a thing the same write takes away", () => {
    const mine = { ...SERVICE, props: { ...SERVICE.props, daive_by: "claude" } }
    const planned = plan(
      {
        remove: ["s"],
        relations: [{ name: "CONTRADICTS", from: { id: "s" }, to: { id: "s" }, quote: null }],
      },
      { held: new Map([["s", mine]]) },
    )
    assert.isTrue("issues" in planned)
  })

  it("holds a relation of a thing to itself", () => {
    const relation = { name: "CONTRADICTS", from: { id: "s" }, to: { id: "s" }, quote: null }
    assert.deepStrictEqual(placesOf({ relations: [relation] }), ["relations.0"])
  })
})

describe("what a write of Claude's leaves as it is", () => {
  it("is a field the ontology no longer has, still found by what it says", () => {
    const its = { ...SERVICE, props: { ...SERVICE.props, daive_by: "claude", owner: "Ada" } }
    const things = [{ ...THING, id: "s" }]
    const planned = plan({ things }, { held: new Map([["s", its]]) })
    assert.isFalse("issues" in planned)
    if ("issues" in planned) return
    const set = planned.params.things[0]?.set ?? {}
    assert.notProperty(set, "owner")
    assert.strictEqual(set.daive_words, "Mailer\nAda")
  })

  it("is a relation of mine, beside one of its own a hand left there", () => {
    const edge = (id: string, by: string) => ({
      id,
      name: "CONTRADICTS",
      from: "s",
      fromLabels: ["Service"],
      to: "o",
      toLabels: ["Service"],
      at: 4,
      props: { daive_id: id, daive_by: by },
    })
    const planned = plan(
      {
        relations: [{ name: "CONTRADICTS", from: { id: "s" }, to: { id: "o" }, quote: "again" }],
      },
      {
        held: new Map([
          ["s", SERVICE],
          ["o", { ...SERVICE, id: "o" }],
        ]),
        edges: [edge("its", "claude"), edge("mine", "me")],
      },
    )
    assert.isFalse("issues" in planned)
    if ("issues" in planned) return
    assert.deepStrictEqual([planned.relations.length, planned.edges[0]?.id], [0, "mine"])
  })
})

describe("what a write stands on", () => {
  it("is every thing it changes or relates, as it was read, and that the new ones are not there", () => {
    const planned = plan({
      things: [{ ...THING, as: "$1" }],
      relations: [{ name: "CONTRADICTS", from: { as: "$1" }, to: { id: "s" }, quote: null }],
    })
    assert.isFalse("issues" in planned)
    if ("issues" in planned) return
    assert.deepStrictEqual(planned.params.seen, [
      { key: "shop/n0", at: -1 },
      { key: "shop/s", at: 3 },
    ])
    assert.deepStrictEqual(planned.params.links, [
      { id: "r0", name: "CONTRADICTS", from: "shop/n0", to: "shop/s", at: -1 },
    ])
    assert.strictEqual(planned.relations[0]?.title, "Mailer CONTRADICTS Payment")
  })
})
