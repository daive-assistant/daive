import { assert, describe, it } from "@effect/vitest"
import { AsyncResult, Atom } from "effect/reactivity"
import { linkablesOf } from "./linking.ts"
import type { LinkSource, TargetLook } from "./plugin.ts"
import type { Contributed } from "./slots.tsx"

const Icon = () => null
const search: LinkSource["search"] = () => Atom.make(AsyncResult.success([]))

const looks = (
  entries: ReadonlyArray<readonly [string, string, LinkSource | undefined]>,
): ReadonlyMap<string, Contributed<TargetLook>> =>
  new Map(
    entries.map(([kind, plugin, link]) => [
      kind,
      { plugin, value: { icon: Icon, ...(link === undefined ? {} : { link }) } },
    ]),
  )

describe("linkablesOf", () => {
  it("lists the kinds that give a link source, in order, with their words", () => {
    const found = linkablesOf(
      looks([
        ["acme.issue", "acme", { prefix: "acme", aliases: ["issue"], search }],
        ["acme.board", "acme", undefined],
        ["other.review", "other", { prefix: "review", search }],
      ]),
    )
    assert.deepStrictEqual(
      found.map((one) => [one.kind, one.plugin, one.prefix, one.words]),
      [
        ["acme.issue", "acme", "acme", ["acme", "issue"]],
        ["other.review", "other", "review", ["review"]],
      ],
    )
  })

  it("keeps each word for the first plugin that gives it", () => {
    const found = linkablesOf(
      looks([
        ["acme.issue", "acme", { prefix: "issue", search }],
        ["other.issue", "other", { prefix: "issue", search }],
        ["third.ticket", "third", { prefix: "ticket", aliases: ["issue", "tk"], search }],
      ]),
    )
    assert.deepStrictEqual(
      found.map((one) => [one.kind, one.words]),
      [
        ["acme.issue", ["issue"]],
        ["third.ticket", ["ticket", "tk"]],
      ],
    )
  })

  it("leaves out a word that is not one", () => {
    const found = linkablesOf(
      looks([
        ["acme.issue", "acme", { prefix: "Issue", search }],
        ["other.item", "other", { prefix: "item", aliases: ["it em", "-x"], search }],
      ]),
    )
    assert.deepStrictEqual(
      found.map((one) => [one.kind, one.words]),
      [["other.item", ["item"]]],
    )
  })
})

describe("linkablesOf, prefixes first", () => {
  it("gives a word to a later kind's prefix before an earlier kind's alias", () => {
    const found = linkablesOf(
      looks([
        ["acme.ticket", "acme", { prefix: "ticket", aliases: ["issue"], search }],
        ["other.issue", "other", { prefix: "issue", search }],
      ]),
    )
    assert.deepStrictEqual(
      found.map((one) => [one.kind, one.words]),
      [
        ["acme.ticket", ["ticket"]],
        ["other.issue", ["issue"]],
      ],
    )
  })
})
