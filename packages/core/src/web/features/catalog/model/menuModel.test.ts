import {
  actionsFor,
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type Launchable,
  literal,
  type MenuContext,
  type MenuItem,
  nextStep,
  type TargetKindInfo,
  type TargetSnapshot,
  type Workspace,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  blockedNextStep,
  filterMenu,
  linkedChips,
  menuOf,
  needsWorkspace,
  nextStepLookOf,
  recommendationOf,
  sharedReasons,
  snapshotsOf,
} from "./menuModel.ts"

const snapshot: TargetSnapshot = {
  ref: { kind: "workspace", id: "api" },
  label: "api",
  title: "api",
  url: null,
  href: null,
  stages: [],
  name: "api",
  branch: null,
  values: {},
  workspace: { _tag: "Found", workspace: "api" },
  readAt: 0,
}

const api: Workspace = {
  id: "api",
  name: "api",
  path: "/tmp/api",
  kind: "git",
  remote: null,
  defaultBranch: "main",
  available: true,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
}

const context: MenuContext = { kinds: [], launchables: [], workspaces: [] }

describe("menuModel", () => {
  it("reads the menu of the first target found", () => {
    const state = menuOf(
      [
        { _tag: "Gone", ref: { kind: "workspace", id: "old" }, reason: literal("gone") },
        { _tag: "Found", snapshot },
      ],
      context,
    )
    expect(state._tag).toBe("Ready")
  })

  it("says why when every target is gone", () => {
    const state = menuOf(
      [{ _tag: "Gone", ref: { kind: "workspace", id: "old" }, reason: literal("gone") }],
      context,
    )
    expect(state).toEqual({ _tag: "Gone", reason: literal("gone") })
  })

  it("gives the snapshots only when all are there", () => {
    expect(snapshotsOf([{ _tag: "Found", snapshot }])).toEqual([snapshot])
    expect(
      snapshotsOf([
        { _tag: "Found", snapshot },
        { _tag: "Gone", ref: snapshot.ref, reason: literal("gone") },
      ]),
    ).toBeNull()
  })
})

describe("recommendationOf", () => {
  const kind: TargetKindInfo = {
    kind: "acme.item",
    plugin: "acme",
    label: literal("Item"),
    plural: literal("Items"),
    fields: [],
    stages: [
      { id: "broken", label: literal("Broken"), rule: literal(""), tone: "danger" },
      { id: "open", label: literal("Open"), rule: literal(""), tone: "neutral" },
    ],
    hasBranch: false,
    parses: false,
    events: [],
    views: [{ id: "backend", label: literal("Backend"), stages: [] }],
  }
  const action = (name: string, recommendAt: ReadonlyArray<string>): Launchable => ({
    subject: { kind: "acme", name },
    digest: name,
    label: literal(name),
    description: literal(""),
    inputs: [],
    outputs: [],
    bindings: [{ kind: "acme.item", recommendAt }],
    placement: { _tag: "Here" },
    effects: "read",
    issues: [],
  })
  const item: TargetSnapshot = {
    ...snapshot,
    ref: { kind: "acme.item", id: "1" },
    stages: ["broken", "open"],
  }

  it("names the stage the next step is recommended at, and the others", () => {
    const withActions: MenuContext = {
      ...context,
      kinds: [kind],
      workspaces: [api],
      launchables: [action("fix", ["broken"]), action("look", ["open"])],
    }
    const menu = actionsFor(item, withActions)
    const next = nextStep(menu)
    expect(next).not.toBeNull()
    if (next === null) return
    expect(recommendationOf(item, next, menu, withActions)).toEqual({
      stage: literal("Broken"),
      view: null,
      filter: null,
      others: [literal("look")],
    })
  })

  it("names the view the next step is recommended in, when no stage says it", () => {
    const inView: TargetSnapshot = { ...item, stages: ["open"], views: ["backend"] }
    const recommendedIn: Launchable = {
      ...action("review", []),
      bindings: [{ kind: "acme.item", recommendIn: ["backend"] }],
    }
    const withView: MenuContext = {
      ...context,
      kinds: [kind],
      workspaces: [api],
      launchables: [recommendedIn],
    }
    const menu = actionsFor(inView, withView)
    const next = nextStep(menu)
    expect(next).not.toBeNull()
    if (next === null) return
    expect(recommendationOf(inView, next, menu, withView)).toEqual({
      stage: null,
      view: literal("Backend"),
      filter: null,
      others: [],
    })
  })

  it("names the filter the next step is recommended with, when no stage nor view says it", () => {
    const filtered: TargetSnapshot = { ...item, stages: ["open"], filters: ["f1"] }
    const recommendedWith: Launchable = {
      ...action("review", []),
      bindings: [{ kind: "acme.item", recommendWhen: ["f1"] }],
    }
    const withFilter: MenuContext = {
      ...context,
      kinds: [{ ...kind, filters: [{ id: "f1", label: literal("Large") }] }],
      workspaces: [api],
      launchables: [recommendedWith],
    }
    const menu = actionsFor(filtered, withFilter)
    const next = nextStep(menu)
    expect(next).not.toBeNull()
    if (next === null) return
    expect(recommendationOf(filtered, next, menu, withFilter)).toEqual({
      stage: null,
      view: null,
      filter: literal("Large"),
      others: [],
    })
  })

  const disabled = (name: string): MenuItem => ({
    subject: { kind: "acme", name },
    label: literal(name),
    recommended: false,
    enabled: false,
    reasons: [{ _tag: "NoWorkspace", reason: literal("No workspace follows acme") }],
  })

  it("shows the action that would be the next step, disabled, when no enabled one is", () => {
    const withActions: MenuContext = {
      ...context,
      kinds: [kind],
      launchables: [action("look", ["open"]), action("fix", ["broken"]), action("other", [])],
    }
    const menu = {
      recommended: [],
      groups: [
        {
          kind: "acme",
          label: literal("Acme"),
          items: [disabled("look"), disabled("fix"), disabled("other")],
        },
      ],
    }
    expect(blockedNextStep(item, menu, withActions)?.subject.name).toBe("fix")
    expect(
      blockedNextStep(
        item,
        { ...menu, recommended: [{ ...disabled("x"), enabled: true }] },
        withActions,
      ),
    ).toBeNull()
    expect(blockedNextStep({ ...item, stages: [] }, menu, withActions)).toBeNull()
  })

  it("shows the next step with the action's own label, icon and color, else its name, ▶ and violet", () => {
    const rebase: Launchable = {
      ...action("rebase", ["broken"]),
      label: literal("Rebase a branch"),
      button: { label: literal("Rebase"), icon: "git-branch", color: "teal" },
    }
    const withActions: MenuContext = { ...context, kinds: [kind], launchables: [rebase] }
    expect(nextStepLookOf(item, disabled("rebase"), withActions)).toEqual({
      label: literal("Rebase"),
      icon: "git-branch",
      color: "teal",
      display: "both",
    })
    // An action the catalog no longer lists: the item's name, ▶, violet.
    expect(nextStepLookOf(item, disabled("gone"), withActions)).toEqual({
      label: literal("gone"),
      icon: null,
      color: null,
      display: "both",
    })
  })
})

describe("sharedReasons", () => {
  const item = (name: string, reason: string | null): MenuItem => ({
    subject: { kind: "acme", name },
    label: literal(name),
    recommended: false,
    enabled: reason === null,
    reasons: reason === null ? [] : [{ _tag: "NoWorkspace", reason: literal(reason) }],
  })
  const menuOfItems = (items: ReadonlyArray<MenuItem>) => ({
    recommended: [],
    groups: [{ kind: "acme", label: literal("Acme"), items }],
  })

  it("says once what every disabled item lacks", () => {
    const needs = sharedReasons(
      menuOfItems([item("a", "none"), item("b", "none"), item("c", null)]),
    )
    expect(needs).toEqual([{ _tag: "NoWorkspace", reason: literal("none") }])
    expect(needsWorkspace(needs ?? [])).toBe(true)
  })

  it("leaves one disabled item, or different reasons, to each item", () => {
    expect(sharedReasons(menuOfItems([item("a", "none"), item("c", null)]))).toBeNull()
    expect(sharedReasons(menuOfItems([item("a", "none"), item("b", "other")]))).toBeNull()
  })
})

describe("filterMenu", () => {
  const entry = (name: string): MenuItem => ({
    subject: { kind: "acme", name },
    label: literal(name),
    recommended: false,
    enabled: true,
    reasons: [],
  })
  const menu = {
    recommended: [entry("Résumé")],
    groups: [
      { kind: "acme", label: literal("Acme"), items: [entry("Résumé"), entry("Review")] },
      { kind: "other", label: literal("Others"), items: [entry("count")] },
    ],
  }
  const wordsOf = (item: MenuItem) => item.subject.name

  it("keeps every item without a query", () => {
    expect(filterMenu(menu, "  ", wordsOf)).toBe(menu)
  })

  it("keeps the items that hold the query, accents and case ignored, and drops empty groups", () => {
    const filtered = filterMenu(menu, "RESU", wordsOf)
    expect(filtered.recommended.map((one) => one.subject.name)).toEqual(["Résumé"])
    expect(
      filtered.groups.map((group) => [group.kind, group.items.map((one) => one.subject.name)]),
    ).toEqual([["acme", ["Résumé"]]])
  })
})

describe("linkedChips", () => {
  it("shows each other end once, a certain link over a guess", () => {
    const other = {
      ref: { kind: "issue", id: "1" },
      label: "ISS-1",
      title: "",
      url: null,
      href: "/p/x/1",
      stages: [],
    }
    const link = (certainty: "certain" | "guessed") => ({
      link: { from: snapshot.ref, to: other.ref, relation: "x.mentions", certainty, source: "x" },
      other,
    })
    expect(linkedChips([link("guessed"), link("certain")])).toEqual([
      { ref: other.ref, label: "ISS-1", href: "/p/x/1", guessed: false },
    ])
    expect(linkedChips([link("guessed")])).toEqual([
      { ref: other.ref, label: "ISS-1", href: "/p/x/1", guessed: true },
    ])
  })
})
