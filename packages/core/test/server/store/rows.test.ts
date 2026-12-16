import { isTextKey, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  type HeldRow,
  type Holding,
  type IncomingBatch,
  type PlannedKind,
  planWrite,
  scrubbedText,
  scrubbedValue,
  stableJson,
  type WriteStep,
} from "../../../src/server/store/domain/rows.ts"

const KINDS: ReadonlyMap<string, PlannedKind> = new Map(
  [
    { name: "project", id: "number" as const, owner: null, owns: [] },
    { name: "merge_request", id: "string" as const, owner: null, owns: ["pipeline"] },
    {
      name: "pipeline",
      id: "number" as const,
      owner: { field: "mergeRequest", kind: "merge_request" },
      owns: [],
    },
  ].map((kind) => [kind.name, kind]),
)

const SOURCE = { name: "mine", kinds: ["merge_request", "project"] }

/** What a store holds, in memory: rows by kind, who owns them, and which instances hold them. */
interface Held {
  readonly kind: string
  readonly id: string
  readonly data: Record<string, unknown>
  readonly owner?: { readonly kind: string; readonly id: string }
  /** `mine` is the instance that writes. */
  readonly heldBy?: ReadonlyArray<"mine" | "other">
}

const holdingOf = (held: ReadonlyArray<Held>): Holding => {
  const columns = (row: Held): HeldRow => ({
    id: row.id,
    json: stableJson(row.data),
    fetchedAt: 1,
  })
  return {
    row: (kind, id) => {
      const found = held.find((row) => row.kind === kind && row.id === id)
      return found === undefined ? undefined : columns(found)
    },
    members: (kind) =>
      new Set(
        held
          .filter((row) => row.kind === kind && row.heldBy?.includes("mine") === true)
          .map((row) => row.id),
      ),
    owned: (owner, kind) =>
      held
        .filter(
          (row) => row.kind === kind && row.owner?.kind === owner.kind && row.owner.id === owner.id,
        )
        .map(columns),
    heldElsewhere: (kind, id) =>
      held.some((row) => row.kind === kind && row.id === id && row.heldBy?.includes("other")),
  }
}

const plan = (held: ReadonlyArray<Held>, batch: IncomingBatch) =>
  planWrite({
    owner: "forge",
    source: SOURCE,
    kinds: KINDS,
    holding: holdingOf(held),
    batch,
    scrub: (text) => text.replaceAll("glpat-secret", "•••"),
    now: 100,
  })

const planned = (held: ReadonlyArray<Held>, batch: IncomingBatch) => {
  const made = plan(held, batch)
  if (made._tag === "Refused") throw new Error(JSON.stringify(made.problem))
  return made
}

const refusedKey = (held: ReadonlyArray<Held>, batch: IncomingBatch) => {
  const made = plan(held, batch)
  return made._tag === "Refused" && isTextKey(made.problem) ? made.problem.key : null
}

/** A step in a few words: `Put merge_request:a`. */
const said = (step: WriteStep) =>
  step._tag === "TouchOwned"
    ? `TouchOwned ${step.owner.kind}:${step.owner.id}`
    : `${step._tag} ${step.row.kind}:${step.row.id}`

describe("stableJson and scrubbedValue", () => {
  it("writes equal values as the same text, whatever the order of their keys", () => {
    assert.strictEqual(
      stableJson({ b: [{ d: 1, c: 2 }], a: null }),
      '{"a":null,"b":[{"c":2,"d":1}]}',
    )
    assert.strictEqual(stableJson({ a: 1, b: { c: 2 } }), stableJson({ b: { c: 2 }, a: 1 }))
    assert.strictEqual(stableJson(undefined), "null")
  })

  it("scrubs every text at any depth, and nothing else", () => {
    const scrub = (text: string) => text.replaceAll("secret", "•••")
    assert.deepStrictEqual(
      scrubbedValue(scrub, { a: "a secret", b: [1, true, null, { c: "secret" }] }),
      { a: "a •••", b: [1, true, null, { c: "•••" }] },
    )
  })
})

describe("scrubbedText", () => {
  it("scrubs a literal and what a message is given, never the key of the message", () => {
    const scrub = (text: string) => text.replaceAll("secret", "•••")
    assert.deepStrictEqual(scrubbedText(scrub, literal("a secret")), literal("a •••"))
    assert.deepStrictEqual(
      scrubbedText(scrub, {
        key: "forge.secret",
        params: { n: 3, why: "the secret", inner: literal("secret") },
      }),
      { key: "forge.secret", params: { n: 3, why: "the •••", inner: literal("•••") } },
    )
    assert.deepStrictEqual(scrubbedText(scrub, { key: "forge.secret" }), { key: "forge.secret" })
  })
})

describe("the plan of a write", () => {
  it("writes a new row, holds it, and says it was added, with its id as its kind declares it", () => {
    const made = planned([], {
      full: true,
      rows: { merge_request: [{ id: "a", data: { title: "A" } }], project: [{ id: 7, data: {} }] },
    })
    assert.deepStrictEqual(made.steps.map(said), [
      "Put merge_request:a",
      "Join merge_request:a",
      "Put project:7",
      "Join project:7",
    ])
    assert.deepStrictEqual(made.changes.merge_request?.added, [
      { id: "a", data: { title: "A" }, fetchedAt: 100 },
    ])
    assert.deepStrictEqual(made.changes.project?.added, [{ id: 7, data: {}, fetchedAt: 100 }])
    // Every kind of the source and those they own, changed or not.
    assert.deepStrictEqual(made.changes.pipeline, { added: [], changed: [], gone: [] })
  })

  it("only touches a row read again as it was, and a kept one with all it owns", () => {
    const held: ReadonlyArray<Held> = [
      { kind: "merge_request", id: "a", data: { title: "A", n: 1 }, heldBy: ["mine"] },
      { kind: "merge_request", id: "b", data: { title: "B" }, heldBy: ["mine"] },
    ]
    const made = planned(held, {
      full: true,
      rows: {
        merge_request: [
          { id: "a", data: { n: 1, title: "A" } },
          { id: "b", kept: true },
        ],
      },
    })
    assert.deepStrictEqual(made.steps.map(said), [
      "Touch merge_request:a",
      "Touch merge_request:b",
      "TouchOwned merge_request:b",
    ])
    assert.deepStrictEqual(made.changes.merge_request, { added: [], changed: [], gone: [] })
  })

  it("says a row it held changed, with what it was, and scrubs what it writes", () => {
    const made = planned(
      [{ kind: "merge_request", id: "a", data: { title: "A" }, heldBy: ["mine"] }],
      {
        full: false,
        rows: { merge_request: [{ id: "a", data: { title: "token glpat-secret" } }] },
      },
    )
    assert.deepStrictEqual(made.steps, [
      {
        _tag: "Put",
        row: { kind: "merge_request", id: "a" },
        json: '{"title":"token •••"}',
        owner: null,
      },
    ])
    assert.deepStrictEqual(made.changes.merge_request?.changed, [
      {
        before: { id: "a", data: { title: "A" }, fetchedAt: 1 },
        after: { id: "a", data: { title: "token •••" }, fetchedAt: 100 },
      },
    ])
  })

  it("adds a row another instance already holds to this one, with the rows it owns", () => {
    const made = planned(
      [
        { kind: "merge_request", id: "a", data: { title: "A" }, heldBy: ["other"] },
        {
          kind: "pipeline",
          id: "1",
          data: { mergeRequest: "a", status: "failed" },
          owner: { kind: "merge_request", id: "a" },
        },
      ],
      { full: false, rows: { merge_request: [{ id: "a", data: { title: "A" } }] } },
    )
    assert.deepStrictEqual(made.steps.map(said), [
      "Touch merge_request:a",
      "TouchOwned merge_request:a",
      "Join merge_request:a",
    ])
    assert.deepStrictEqual(
      made.changes.merge_request?.added.map((row) => row.id),
      ["a"],
    )
    assert.deepStrictEqual(made.changes.pipeline?.added, [
      { id: 1, data: { mergeRequest: "a", status: "failed" }, fetchedAt: 100 },
    ])
  })

  it("never rewrites a row another instance holds when it is new to this one: it joins it as it is", () => {
    const owner = { kind: "merge_request", id: "a" }
    const held: ReadonlyArray<Held> = [
      { kind: "merge_request", id: "a", data: { pipeline: "running" }, heldBy: ["other"] },
      { kind: "pipeline", id: "1", data: { mergeRequest: "a", status: "running" }, owner },
    ]
    const made = planned(held, {
      full: true,
      rows: {
        merge_request: [
          {
            id: "a",
            data: { pipeline: "failed" },
            children: { pipeline: [{ id: 1, data: { status: "failed" } }] },
          },
        ],
      },
    })
    // Nothing is put: the holder's next read finds the failure and tells it.
    assert.deepStrictEqual(made.steps.map(said), [
      "Touch merge_request:a",
      "TouchOwned merge_request:a",
      "Join merge_request:a",
    ])
    assert.deepStrictEqual(
      made.changes.merge_request?.added.map((row) => row.data),
      [{ pipeline: "running" }],
    )
    assert.deepStrictEqual(made.changes.merge_request?.changed, [])
    assert.deepStrictEqual(
      made.changes.pipeline?.added.map((row) => row.data),
      [{ mergeRequest: "a", status: "running" }],
    )

    // Once it holds the row, its reads write it as any member's do.
    const member = planned(
      held.map(
        (row): Held => (row.kind === "merge_request" ? { ...row, heldBy: ["mine", "other"] } : row),
      ),
      { full: true, rows: { merge_request: [{ id: "a", data: { pipeline: "failed" } }] } },
    )
    assert.deepStrictEqual(member.steps.map(said), ["Put merge_request:a"])
    assert.strictEqual(member.changes.merge_request?.changed.length, 1)
  })

  it("replaces the rows of a kind given under their owner, and writes their owner field", () => {
    const owner = { kind: "merge_request", id: "a" }
    const held: ReadonlyArray<Held> = [
      { kind: "merge_request", id: "a", data: { title: "A" }, heldBy: ["mine"] },
      { kind: "pipeline", id: "1", data: { mergeRequest: "a", status: "running" }, owner },
      { kind: "pipeline", id: "2", data: { mergeRequest: "a", status: "passed" }, owner },
      { kind: "pipeline", id: "3", data: { mergeRequest: "a", status: "passed" }, owner },
    ]
    const made = planned(held, {
      full: false,
      rows: {
        merge_request: [
          {
            id: "a",
            data: { title: "A" },
            children: {
              pipeline: [
                { id: 1, data: { status: "failed", mergeRequest: "someone else" } },
                { id: 2, kept: true },
                { id: 4, data: { status: "running" } },
              ],
            },
          },
        ],
      },
    })
    assert.deepStrictEqual(made.steps.map(said), [
      "Touch merge_request:a",
      "Put pipeline:1",
      "Touch pipeline:2",
      "Put pipeline:4",
      "Delete pipeline:3",
    ])
    const put = made.steps.find((step) => step._tag === "Put")
    assert.deepStrictEqual(put?._tag === "Put" ? [put.json, put.owner] : null, [
      '{"mergeRequest":"a","status":"failed"}',
      owner,
    ])
    assert.deepStrictEqual(
      made.changes.pipeline?.changed.map((change) => [
        change.before.data.status,
        change.after.data.status,
      ]),
      [["running", "failed"]],
    )
    assert.deepStrictEqual(
      made.changes.pipeline?.added.map((row) => row.id),
      [4],
    )
    assert.deepStrictEqual(
      made.changes.pipeline?.gone.map((gone) => [gone.row.id, gone.deleted]),
      [[3, true]],
    )
  })

  it("keeps the rows of a kind that is not named, and removes them all for an empty list", () => {
    const owner = { kind: "merge_request", id: "a" }
    const held: ReadonlyArray<Held> = [
      { kind: "merge_request", id: "a", data: { title: "A" }, heldBy: ["mine"] },
      { kind: "pipeline", id: "1", data: { mergeRequest: "a" }, owner },
    ]
    const row = { id: "a", data: { title: "A2" } }
    assert.deepStrictEqual(
      planned(held, { full: false, rows: { merge_request: [row] } }).steps.map(said),
      ["Put merge_request:a"],
    )
    assert.deepStrictEqual(
      planned(held, {
        full: false,
        rows: { merge_request: [{ ...row, children: { pipeline: [] } }] },
      }).steps.map(said),
      ["Put merge_request:a", "Delete pipeline:1"],
    )
  })

  it("lets the rows a full read does not give leave, and deletes those nothing else holds", () => {
    const held: ReadonlyArray<Held> = [
      { kind: "merge_request", id: "a", data: {}, heldBy: ["mine"] },
      { kind: "merge_request", id: "b", data: {}, heldBy: ["mine", "other"] },
      { kind: "merge_request", id: "c", data: {}, heldBy: ["other"] },
      { kind: "pipeline", id: "1", data: {}, owner: { kind: "merge_request", id: "a" } },
      { kind: "pipeline", id: "2", data: {}, owner: { kind: "merge_request", id: "b" } },
      { kind: "project", id: "7", data: {}, heldBy: ["mine"] },
    ]
    const made = planned(held, { full: true, rows: { project: [{ id: 7, kept: true }] } })
    assert.deepStrictEqual(made.steps.map(said), [
      "Touch project:7",
      "TouchOwned project:7",
      "Leave merge_request:a",
      "Leave merge_request:b",
      "Delete pipeline:1",
      "Delete merge_request:a",
    ])
    assert.deepStrictEqual(
      made.changes.merge_request?.gone.map((gone) => [gone.row.id, gone.deleted]),
      [
        ["a", true],
        ["b", false],
      ],
    )
    assert.deepStrictEqual(
      made.changes.pipeline?.gone.map((gone) => [gone.row.id, gone.deleted]),
      [
        [2, false],
        [1, true],
      ],
    )
  })

  it("lets only the rows a partial read names leave", () => {
    const held: ReadonlyArray<Held> = [
      { kind: "merge_request", id: "a", data: {}, heldBy: ["mine"] },
      { kind: "merge_request", id: "b", data: {}, heldBy: ["mine"] },
      { kind: "merge_request", id: "c", data: {}, heldBy: ["mine"] },
    ]
    const made = planned(held, {
      full: false,
      rows: { merge_request: [{ id: "c", kept: true }] },
      // `c` is given by the same read, `z` was never held: neither leaves.
      gone: { merge_request: ["a", "a", "c", "z"] },
    })
    assert.deepStrictEqual(made.steps.map(said), [
      "Touch merge_request:c",
      "TouchOwned merge_request:c",
      "Leave merge_request:a",
      "Delete merge_request:a",
    ])
  })

  it("keeps a row one owner lost when the same read gives it to another", () => {
    const held: ReadonlyArray<Held> = [
      { kind: "merge_request", id: "a", data: {}, heldBy: ["mine"] },
      { kind: "merge_request", id: "b", data: {}, heldBy: ["mine"] },
      {
        kind: "pipeline",
        id: "1",
        data: { mergeRequest: "a" },
        owner: { kind: "merge_request", id: "a" },
      },
    ]
    const made = planned(held, {
      full: true,
      rows: {
        merge_request: [
          { id: "a", data: {}, children: { pipeline: [] } },
          { id: "b", data: {}, children: { pipeline: [{ id: 1, data: {} }] } },
        ],
      },
    })
    assert.deepStrictEqual(made.steps.map(said), [
      "Touch merge_request:a",
      "Touch merge_request:b",
      "Put pipeline:1",
    ])
  })

  it("refuses a kind the source does not list, at the top or in what left", () => {
    assert.strictEqual(
      refusedKey([], { full: true, rows: { pipeline: [{ id: 1, data: {} }] } }),
      "core.store.batch.kind",
    )
    assert.strictEqual(
      refusedKey([], { full: true, rows: { user: [{ id: "u", data: {} }] } }),
      "core.store.batch.kind",
    )
    assert.strictEqual(
      refusedKey([], { full: false, rows: {}, gone: { pipeline: [1] } }),
      "core.store.batch.kind",
    )
  })

  it("refuses rows under a row that does not own their kind", () => {
    assert.strictEqual(
      refusedKey([], {
        full: true,
        rows: { project: [{ id: 7, data: {}, children: { pipeline: [] } }] },
      }),
      "core.store.batch.child",
    )
    assert.strictEqual(
      refusedKey([], {
        full: true,
        rows: {
          merge_request: [
            {
              id: "a",
              data: {},
              children: { pipeline: [{ id: 1, data: {}, children: { pipeline: [] } }] },
            },
          ],
        },
      }),
      "core.store.batch.child",
    )
  })

  it("refuses to keep a row the instance does not hold", () => {
    const held: ReadonlyArray<Held> = [
      { kind: "merge_request", id: "a", data: {}, heldBy: ["other"] },
      { kind: "merge_request", id: "b", data: {}, heldBy: ["mine"] },
    ]
    assert.strictEqual(
      refusedKey(held, { full: true, rows: { merge_request: [{ id: "a", kept: true }] } }),
      "core.store.batch.kept",
    )
    assert.strictEqual(
      refusedKey(held, {
        full: true,
        rows: {
          merge_request: [{ id: "b", data: {}, children: { pipeline: [{ id: 9, kept: true }] } }],
        },
      }),
      "core.store.batch.kept",
    )
  })
})
