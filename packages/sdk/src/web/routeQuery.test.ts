import { assert, describe, it } from "@effect/vitest"
import {
  listParam,
  oneOfParam,
  paramsOf,
  type QueryCodec,
  type QueryMemory,
  restoredQuery,
  searchOf,
} from "./routeQuery.ts"

describe("listParam", () => {
  it("reads a comma list, trimmed, once each", () => {
    assert.deepStrictEqual(listParam(new URLSearchParams("a=x, y,,x"), "a"), ["x", "y"])
  })

  it("reads a repeated parameter too", () => {
    assert.deepStrictEqual(listParam(new URLSearchParams("a=x&a=y,z"), "a"), ["x", "y", "z"])
  })

  it("is empty when absent", () => {
    assert.deepStrictEqual(listParam(new URLSearchParams(""), "a"), [])
  })
})

describe("oneOfParam", () => {
  const SORTS = ["updated", "priority"] as const

  it("keeps a known value", () => {
    assert.strictEqual(oneOfParam(new URLSearchParams("sort=priority"), "sort", SORTS), "priority")
  })

  it("refuses an unknown or absent one", () => {
    assert.isNull(oneOfParam(new URLSearchParams("sort=size"), "sort", SORTS))
    assert.isNull(oneOfParam(new URLSearchParams(""), "sort", SORTS))
  })
})

describe("paramsOf and searchOf", () => {
  it("leave the defaults out and keep commas readable", () => {
    const params = paramsOf({ stage: "ready", block: null, q: "", labels: ["a", "b"], none: [] })
    assert.strictEqual(searchOf(params), "?stage=ready&labels=a,b")
  })

  it("give nothing for nothing", () => {
    assert.strictEqual(searchOf(paramsOf({ q: undefined })), "")
  })
})

interface Query {
  readonly view: string
  readonly q: string
}

const codec: QueryCodec<Query> = {
  decode: (params) => ({ view: params.get("view") ?? "mine", q: params.get("q") ?? "" }),
  encode: (query) =>
    searchOf(paramsOf({ view: query.view === "mine" ? null : query.view, q: query.q })),
}

const memory: QueryMemory<Query> = {
  keyOf: (query) => `list.${query.view}`,
  kept: (query) => searchOf(paramsOf({ q: query.q })).slice(1),
}

describe("restoredQuery", () => {
  const stored = (key: string) => (key === "list.mine" ? "q=bug" : null)

  it("reads the address when it says anything", () => {
    assert.deepStrictEqual(restoredQuery(codec, new URLSearchParams("view=all"), memory, stored), {
      view: "all",
      q: "",
    })
  })

  it("takes back what is remembered on a bare visit", () => {
    assert.deepStrictEqual(restoredQuery(codec, new URLSearchParams(""), memory, stored), {
      view: "mine",
      q: "bug",
    })
  })

  it("gives the defaults without memory", () => {
    assert.deepStrictEqual(restoredQuery(codec, new URLSearchParams(""), undefined, stored), {
      view: "mine",
      q: "",
    })
  })
})
