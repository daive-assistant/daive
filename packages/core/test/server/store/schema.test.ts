import { isTextKey, literal, type Text } from "@daive/sdk/contracts"
import { defineStore, ref, STORE_FIELD_PATTERN, STORE_NAME_PATTERN } from "@daive/sdk/plugin"
import { assert, describe, it } from "@effect/vitest"
import {
  checkStore,
  declaredStoreOf,
  fingerprintTextOf,
  type StoreDeclaration,
} from "../../../src/server/store/domain/schema.ts"

const PATTERNS = { name: STORE_NAME_PATTERN, field: STORE_FIELD_PATTERN }

/** The key of a problem's text: tests assert on keys, never on sentences. */
const keyOf = (text: Text) => (isTextKey(text) ? text.key.replace("core.store.", "") : null)

const problemsOf = (declaration: StoreDeclaration) => {
  const checked = checkStore(declaration, PATTERNS)
  return checked._tag === "Refused" ? checked.problems.map(keyOf) : []
}

const FORGE = defineStore({
  kinds: {
    project: { id: "number", fields: { path: "string" }, indexes: ["path"] },
    merge_request: {
      id: "string",
      fields: { project: ref("project"), state: "string", labels: "string[]" },
      indexes: ["project", "state", "state"],
      lazy: ["commits"],
    },
    pipeline: {
      id: "number",
      fields: { mergeRequest: ref("merge_request", { owner: true }), status: "string" },
    },
    discussion: {
      id: "string",
      fields: { mergeRequest: ref("merge_request", { owner: true }) },
    },
  },
  sources: {
    mine: { label: literal("Mine"), kinds: ["merge_request", "project"] },
  },
})

describe("a store's declaration, checked", () => {
  it("says which kind owns which, by which field, in the order they were declared", () => {
    const checked = checkStore(FORGE, PATTERNS)
    assert.strictEqual(checked._tag, "Checked")
    if (checked._tag !== "Checked") return
    const { kinds, sources } = checked.schema
    assert.deepStrictEqual(
      [...kinds.keys()],
      ["project", "merge_request", "pipeline", "discussion"],
    )
    assert.deepStrictEqual(kinds.get("merge_request")?.owns, ["pipeline", "discussion"])
    assert.isNull(kinds.get("merge_request")?.owner)
    assert.deepStrictEqual(kinds.get("pipeline")?.owner, {
      field: "mergeRequest",
      kind: "merge_request",
    })
    assert.deepStrictEqual(kinds.get("merge_request")?.indexes, ["project", "state"])
    assert.deepStrictEqual(kinds.get("merge_request")?.lazy, ["commits"])
    assert.deepStrictEqual(sources.get("mine")?.kinds, ["merge_request", "project"])
  })

  it("refuses a name that cannot be one, for a kind, a source, a field or a value read on demand", () => {
    assert.deepStrictEqual(
      problemsOf({
        kinds: {
          MergeRequest: { id: "string", fields: { "merge-state": "string" }, lazy: ["$.jobs"] },
        },
        sources: { "forge.mine": { label: literal("Mine"), kinds: [] } },
      }),
      ["declaration.name", "declaration.fieldName", "declaration.fieldName", "declaration.name"],
    )
  })

  it("refuses a reference, an index or a source's kind that names nothing declared", () => {
    assert.deepStrictEqual(
      problemsOf({
        kinds: {
          note: { id: "string", fields: { thread: ref("thread") }, indexes: ["author"] },
        },
        sources: { mine: { label: literal("Mine"), kinds: ["thread"] } },
      }),
      ["declaration.unknownRef", "declaration.unknownIndex", "declaration.unknownSourceKind"],
    )
  })

  it("keeps the key and the label of a kind, each a field of one text or number", () => {
    const user = { id: "string", fields: { login: "string", name: "string" } } as const
    const declaration = {
      kinds: { user: { ...user, keyField: "login", labelField: "name" } },
      sources: {},
    }
    const checked = checkStore(declaration, PATTERNS)
    assert.strictEqual(checked._tag, "Checked")
    if (checked._tag !== "Checked") return
    const [kind] = declaredStoreOf("forge", checked.schema).kinds
    assert.deepStrictEqual([kind?.keyField, kind?.labelField], ["login", "name"])
    // The rows are kept the same way: nothing is read again for it.
    assert.strictEqual(
      fingerprintTextOf(declaration),
      fingerprintTextOf({ kinds: { user }, sources: {} }),
    )
    assert.deepStrictEqual(
      problemsOf({
        kinds: {
          user: {
            id: "string",
            fields: { isMe: "boolean" },
            keyField: "gone",
            labelField: "isMe",
          },
        },
        sources: {},
      }),
      ["declaration.identity", "declaration.identity"],
    )
  })

  it("refuses two owners, an owner that is owned, and a value read on demand named as a field", () => {
    assert.deepStrictEqual(
      problemsOf({
        kinds: {
          a: { id: "string", fields: {} },
          b: { id: "string", fields: { a: ref("a", { owner: true }) }, lazy: ["a"] },
          c: {
            id: "string",
            fields: { a: ref("a", { owner: true }), b: ref("b", { owner: true }) },
          },
          d: { id: "string", fields: { b: ref("b", { owner: true }) } },
          e: { id: "string", fields: { e: ref("e", { owner: true }) } },
        },
        sources: {},
      }),
      [
        "declaration.lazyIsField",
        "declaration.owners",
        "declaration.ownerOwned",
        "declaration.ownerOwned",
      ],
    )
  })

  it("refuses a source that lists a kind another kind owns", () => {
    assert.deepStrictEqual(
      problemsOf({ ...FORGE, sources: { mine: { label: literal("Mine"), kinds: ["pipeline"] } } }),
      ["declaration.ownedSourceKind"],
    )
  })
})

describe("a store's channels, checked", () => {
  it("say the sources each speaks for, once", () => {
    const checked = checkStore(
      { ...FORGE, channels: { socket: { label: literal("Live"), sources: ["mine", "mine"] } } },
      PATTERNS,
    )
    assert.strictEqual(checked._tag, "Checked")
    if (checked._tag !== "Checked") return
    assert.deepStrictEqual(checked.schema.channels.get("socket")?.sources, ["mine"])
  })

  it("are refused by a name that cannot be one, or for a source that is not declared", () => {
    assert.deepStrictEqual(
      problemsOf({
        ...FORGE,
        channels: {
          "Web-Socket": { label: literal("Live"), sources: [] },
          socket: { label: literal("Live"), sources: ["theirs"] },
        },
      }),
      ["declaration.name", "declaration.unknownChannelSource"],
    )
  })

  it("change nothing of how rows are kept", () => {
    assert.strictEqual(
      fingerprintTextOf({
        ...FORGE,
        channels: { socket: { label: literal("Live"), sources: ["mine"] } },
      }),
      fingerprintTextOf(FORGE),
    )
  })
})

describe("a store's fingerprint", () => {
  it("is the same for the same declaration, however it is written", () => {
    const again: StoreDeclaration = {
      sources: {
        mine: { label: literal("My merge requests"), kinds: ["project", "merge_request"] },
      },
      kinds: Object.fromEntries(Object.entries(FORGE.kinds).reverse()),
    }
    assert.strictEqual(fingerprintTextOf(again), fingerprintTextOf(FORGE))
  })

  it("changes with a kind, a field, an index, a value read on demand, a source's kinds or the version", () => {
    const { merge_request } = FORGE.kinds
    const others: ReadonlyArray<StoreDeclaration> = [
      { ...FORGE, version: 2 },
      { ...FORGE, kinds: { ...FORGE.kinds, user: { id: "string", fields: {} } } },
      {
        ...FORGE,
        kinds: {
          ...FORGE.kinds,
          merge_request: {
            ...merge_request,
            fields: { ...merge_request.fields, draft: "boolean" },
          },
        },
      },
      { ...FORGE, kinds: { ...FORGE.kinds, merge_request: { ...merge_request, indexes: [] } } },
      { ...FORGE, kinds: { ...FORGE.kinds, merge_request: { ...merge_request, lazy: [] } } },
      { ...FORGE, sources: { mine: { label: literal("Mine"), kinds: ["merge_request"] } } },
    ]
    const texts = new Set([FORGE, ...others].map(fingerprintTextOf))
    assert.strictEqual(texts.size, others.length + 1)
  })
})

describe("a store as the rest of Daive reads of it", () => {
  it("names its kinds and sources in whole, without what is read on demand", () => {
    const checked = checkStore(FORGE, PATTERNS)
    if (checked._tag !== "Checked") throw new Error("The declaration of the test is refused.")
    const declared = declaredStoreOf("forge", checked.schema)
    assert.strictEqual(declared.plugin, "forge")
    assert.deepStrictEqual(declared.kinds, [
      { kind: "forge.project", id: "number", fields: { path: "string" } },
      {
        kind: "forge.merge_request",
        id: "string",
        fields: { project: { ref: "forge.project" }, state: "string", labels: "string[]" },
      },
      {
        kind: "forge.pipeline",
        id: "number",
        fields: { mergeRequest: { ref: "forge.merge_request", owner: true }, status: "string" },
      },
      {
        kind: "forge.discussion",
        id: "string",
        fields: { mergeRequest: { ref: "forge.merge_request", owner: true } },
      },
    ])
    assert.deepStrictEqual(declared.sources, [
      {
        source: "forge.mine",
        label: literal("Mine"),
        kinds: ["forge.merge_request", "forge.project"],
      },
    ])
  })
})
