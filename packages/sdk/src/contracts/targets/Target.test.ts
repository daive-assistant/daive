import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { entityKey, entityRefOf } from "../store/Entity.ts"
import { WORKSPACE_FIELDS, WORKTREE_FIELDS, worktreeId } from "./coreKinds.ts"
import { CORE_RELATIONS, otherEndOf } from "./Link.ts"
import {
  BUILTIN_FIELDS,
  builtinFields,
  fieldValueOf,
  isBuiltinField,
  parseTargetKey,
  summaryOf,
  TargetKindName,
  TargetRef,
  type TargetSnapshot,
  targetKey,
} from "./Target.ts"

describe("target keys", () => {
  it("round-trips, ids may hold colons", () => {
    const ref = { kind: "worktree", id: worktreeId("api", "feat:x") }
    assert.strictEqual(targetKey(ref), "worktree:api:feat:x")
    assert.deepStrictEqual(parseTargetKey(targetKey(ref)), ref)
    assert.strictEqual(parseTargetKey("nokind"), null)
    assert.strictEqual(parseTargetKey(":id"), null)
    assert.strictEqual(parseTargetKey("kind:"), null)
  })

  it("is the key of the row a plugin keeps in its store: a target is an entity", () => {
    const row = entityRefOf("gitlab", "merge_request", 42)
    assert.deepStrictEqual(Schema.decodeUnknownSync(TargetRef)(row), row)
    assert.strictEqual(targetKey(row), entityKey(row))
    assert.strictEqual(targetKey(row), "gitlab.merge_request:42")
  })
})

describe("target kind names", () => {
  it("are the core's bare names and a plugin's prefixed ones", () => {
    const named = Schema.is(TargetKindName)
    for (const good of ["workspace", "worktree", "gitlab.merge_request", "my-plugin.thing_2"]) {
      assert.isTrue(named(good), good)
    }
    for (const bad of ["", "Workspace", "a.b.c", "gitlab.", ".merge_request", "gitlab.Merge"]) {
      assert.isFalse(named(bad), bad)
    }
  })
})

describe("built-in fields", () => {
  it("are the five, in order, the title with the kind's trust", () => {
    const fields = builtinFields("outside")
    assert.deepStrictEqual(
      fields.map((field) => field.name),
      [...BUILTIN_FIELDS],
    )
    assert.strictEqual(fields.find((field) => field.name === "title")?.trust, "outside")
    assert.isTrue(fields.every((field) => field.builtin))
    assert.isTrue(isBuiltinField("branch"))
    assert.isFalse(isBuiltinField("iid"))
  })

  it("are never declared again by the core kinds", () => {
    for (const field of [...WORKSPACE_FIELDS, ...WORKTREE_FIELDS]) {
      assert.isFalse(isBuiltinField(field.name), field.name)
    }
  })
})

describe("a snapshot", () => {
  const snapshot: TargetSnapshot = {
    ref: { kind: "gitlab.merge_request", id: "1" },
    label: "team/api!1",
    title: "Fix it",
    url: null,
    href: null,
    stages: ["review"],
    views: ["mine"],
    name: "fix-it",
    branch: "fix-it",
    values: { iid: 1 },
    workspace: { _tag: "Nowhere", reason: { literal: "no" } },
    readAt: 0,
  }

  it("reads built-ins from the snapshot and others from values", () => {
    assert.strictEqual(fieldValueOf(snapshot, "label"), "team/api!1")
    assert.strictEqual(fieldValueOf(snapshot, "url"), null)
    assert.strictEqual(fieldValueOf(snapshot, "iid"), 1)
    assert.strictEqual(fieldValueOf(snapshot, "threads"), undefined)
    assert.strictEqual(fieldValueOf(snapshot, "toString"), undefined)
  })

  it("gives its summary: what a list shows, its views and filters only when its kind says", () => {
    assert.deepStrictEqual(summaryOf(snapshot), {
      ref: snapshot.ref,
      label: "team/api!1",
      title: "Fix it",
      url: null,
      href: null,
      stages: ["review"],
      views: ["mine"],
    })
  })
})

describe("otherEndOf", () => {
  it("gives the other end, or null", () => {
    const link = {
      from: { kind: "worktree", id: "api:x" },
      to: { kind: "gitlab.merge_request", id: "1" },
      relation: CORE_RELATIONS.produced,
      certainty: "certain" as const,
      source: "core",
    }
    assert.deepStrictEqual(otherEndOf(link, link.from), link.to)
    assert.deepStrictEqual(otherEndOf(link, link.to), link.from)
    assert.strictEqual(otherEndOf(link, { kind: "workspace", id: "api" }), null)
  })
})
