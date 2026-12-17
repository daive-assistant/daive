import { assert, describe, it } from "@effect/vitest"
import {
  actionKindProblem,
  declaredActionKindsProblem,
  localNameProblem,
  operationProblem,
  publishProblem,
  relationAllowed,
  targetKindProblem,
  undeclaredActionKindProblem,
  wholeName,
} from "../../../src/server/catalog/domain/registryChecks.ts"

const none: ReadonlySet<string> = new Set()

describe("wholeName", () => {
  it("prefixes a plugin's local name, and leaves the core's as it is", () => {
    assert.strictEqual(wholeName("forge", "merge_request"), "forge.merge_request")
    assert.strictEqual(wholeName("core", "workspace"), "workspace")
  })
})

describe("localNameProblem", () => {
  it("takes a local name", () => {
    assert.isNull(localNameProblem("forge", "merge_request", "target kind"))
    assert.isNull(localNameProblem("core", "workspace", "target kind"))
  })

  it("refuses a name with a dot, its own prefix or another's, and a name that is not one", () => {
    assert.include(localNameProblem("forge", "forge.merge_request", "target kind"), "local name")
    assert.include(localNameProblem("forge", "tracker.issue", "target kind"), "local name")
    assert.include(localNameProblem("core", "core.workspace", "target kind"), "local name")
    assert.include(localNameProblem("forge", "Merge", "target kind"), "no valid name")
    assert.include(localNameProblem("forge", "a".repeat(41), "operation"), "40")
  })
})

describe("targetKindProblem", () => {
  const kind = {
    kind: "merge_request",
    fields: { iid: {} },
    stages: [{ id: "draft" }, { id: "ready" }],
    views: [{ id: "mine", stages: ["draft"] }],
  }

  it("takes a sound kind", () => {
    assert.isNull(targetKindProblem("forge", kind, none))
    assert.isNull(
      targetKindProblem("forge", { ...kind, store: { query: { kind: "merge_request" } } }, none),
    )
  })

  it("refuses each problem of its declaration", () => {
    const problem = (patch: object, registered = none) =>
      targetKindProblem("forge", { ...kind, ...patch }, registered)
    assert.include(problem({ kind: "tracker.issue" }), "local name")
    assert.include(problem({}, new Set(["forge.merge_request"])), "twice")
    assert.include(problem({ fields: { title: {} } }), "every kind has already")
    assert.include(problem({ stages: [{ id: "draft" }, { id: "draft" }] }), "stage")
    assert.include(problem({ views: [kind.views[0], kind.views[0]] }), "view")
    assert.include(problem({ views: [{ id: "mine", stages: ["merged"] }] }), "does not declare")
    assert.include(problem({ store: { query: { kind: "pipeline" } } }), "kind of its rows")
  })

  it("takes the same local name from two plugins: their whole names differ", () => {
    assert.isNull(targetKindProblem("tracker", kind, new Set(["forge.merge_request"])))
  })
})

describe("actionKindProblem", () => {
  it("takes one global name, held by one owner", () => {
    assert.isNull(actionKindProblem("reviews", "review", new Map()))
    assert.include(
      actionKindProblem("reviews", "review", new Map([["review", "reviews"]])),
      "twice",
    )
    assert.include(
      actionKindProblem("other", "review", new Map([["review", "reviews"]])),
      "held by reviews",
    )
    assert.include(actionKindProblem("other", "session", new Map([["session", "core"]])), "core")
    assert.include(actionKindProblem("reviews", "reviews.review", new Map()), "local name")
  })
})

describe("undeclaredActionKindProblem", () => {
  it("takes a kind its manifest declares, and refuses any other", () => {
    assert.isNull(undeclaredActionKindProblem("reviews", "review", ["review"]))
    assert.include(undeclaredActionKindProblem("reviews", "review", []), "does not declare")
    assert.include(undeclaredActionKindProblem("reviews", "review", ["other"]), "actionKinds")
  })
})

describe("declaredActionKindsProblem", () => {
  it("takes kinds nobody else declares", () => {
    assert.isNull(declaredActionKindsProblem("reviews", [], new Map()))
    assert.isNull(declaredActionKindsProblem("reviews", ["review"], new Map([["other", "x"]])))
  })

  it("refuses a kind declared by another plugin, twice, or badly named", () => {
    assert.include(
      declaredActionKindsProblem("reviews", ["review"], new Map([["review", "other"]])),
      "one owner",
    )
    assert.include(declaredActionKindsProblem("reviews", ["review", "review"], new Map()), "twice")
    assert.include(
      declaredActionKindsProblem("reviews", ["reviews.review"], new Map()),
      "local name",
    )
  })
})

describe("operationProblem", () => {
  const operation = { id: "read_merge_request", kind: "merge_request", effect: "read" }
  const kinds = new Set(["forge.merge_request"])

  it("takes an operation on a kind of its own plugin", () => {
    assert.isNull(operationProblem("forge", operation, none, kinds))
  })

  it("refuses a name that is not local, twice, on no kind or on another plugin's", () => {
    assert.include(
      operationProblem("forge", { ...operation, id: "forge.read" }, none, kinds),
      "local name",
    )
    assert.include(
      operationProblem("forge", operation, new Set(["forge.read_merge_request"]), kinds),
      "twice",
    )
    assert.include(operationProblem("forge", operation, none, none), "did not register")
    assert.include(
      operationProblem(
        "tracker",
        { id: "read", kind: "forge.merge_request", effect: "read" },
        none,
        kinds,
      ),
      "its own plugin",
    )
    assert.include(operationProblem("tracker", operation, none, kinds), "did not register")
  })

  it("holds a function to the same, and names it as one", () => {
    const ids = new Set(["forge.read_merge_request"])
    assert.isNull(operationProblem("forge", operation, none, kinds, "function"))
    assert.strictEqual(
      operationProblem("forge", operation, ids, kinds, "function"),
      'The function "forge.read_merge_request" is registered twice.',
    )
    assert.include(
      operationProblem("forge", operation, none, none, "function"),
      'The function "forge.read_merge_request" works on "merge_request"',
    )
  })

  it("takes a read or a write, and refuses any other effect, which would ask nothing", () => {
    assert.isNull(operationProblem("forge", { ...operation, effect: "write" }, none, kinds))
    for (const effect of ["Write", "delete", "", null, undefined, 1]) {
      assert.include(
        operationProblem("forge", { ...operation, effect }, none, kinds),
        'its effect is "read" or "write"',
        String(effect),
      )
    }
  })
})

describe("publishProblem", () => {
  const kinds = new Set(["forge.merge_request"])

  it("takes a plugin publishing its own kind once", () => {
    assert.isNull(publishProblem("forge", "merge_request", kinds, none))
  })

  it("refuses a kind not registered, another plugin's, or published twice", () => {
    assert.include(publishProblem("forge", "issue", kinds, none), "did not register")
    assert.include(publishProblem("tracker", "forge.merge_request", kinds, none), "local name")
    assert.include(publishProblem("tracker", "merge_request", kinds, none), "did not register")
    assert.include(
      publishProblem("forge", "merge_request", kinds, new Set(["forge.merge_request"])),
      "twice",
    )
  })
})

describe("relationAllowed", () => {
  it("takes the plugin's own relations and the core's, nothing else", () => {
    assert.isTrue(relationAllowed("tracker", "tracker.attached"))
    assert.isTrue(relationAllowed("tracker", "in"))
    assert.isFalse(relationAllowed("tracker", "forge.attached"))
    assert.isFalse(relationAllowed("tracker", "attached"))
    assert.isFalse(relationAllowed("tracker", "tracker.Attached"))
  })
})
