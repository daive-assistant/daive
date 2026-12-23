import { assert, describe, it } from "@effect/vitest"
import { literal } from "../values/Text.ts"
import {
  actionsFor,
  buttonOn,
  isBlocking,
  labelOn,
  type MenuContext,
  nextStep,
  recommendRank,
} from "./menu.ts"
import {
  fixCi,
  here,
  isolated,
  kinds,
  launchable,
  MR,
  mr42,
  mrIn,
  review,
  sessionNew,
  threads,
  triage,
  workspaces,
  wsApi,
  wsNotes,
} from "./testFixtures.ts"

const context = (more: Partial<MenuContext> = {}): MenuContext => ({
  kinds,
  launchables: [fixCi, threads, review, here, isolated, triage, sessionNew],
  workspaces,
  actionKinds: [
    { kind: "session", plugin: "core", label: literal("Sessions") },
    { kind: "agent", plugin: "agents", label: literal("Agent"), plural: literal("Agents") },
  ],
  ...more,
})

const names = (items: ReadonlyArray<{ readonly subject: { readonly name: string } }>) =>
  items.map(({ subject }) => subject.name)

describe("actionsFor", () => {
  it("hides what is not offered, and groups by kind in registration order", () => {
    const menu = actionsFor(mr42, context())
    assert.deepStrictEqual(
      menu.groups.map((group) => [group.kind, names(group.items)]),
      [
        ["session", ["new"]],
        ["agent", ["fix-ci", "threads", "review", "here"]],
      ],
    )
    assert.deepStrictEqual(menu.groups[1]?.label, literal("Agents"))
    const onWorkspace = actionsFor(wsApi, context())
    assert.deepStrictEqual(
      onWorkspace.groups.map((group) => [group.kind, names(group.items)]),
      [
        ["session", ["new"]],
        ["agent", ["isolated"]],
      ],
    )
  })

  it("leaves out an action kept out of the menus, recommended or not", () => {
    const hidden = { ...fixCi, inMenus: false }
    const target = mrIn("5", "api", ["ci_failed"])
    assert.deepStrictEqual(
      names(actionsFor(target, context({ launchables: [fixCi] })).recommended),
      ["fix-ci"],
    )
    const menu = actionsFor(target, context({ launchables: [hidden, review] }))
    assert.deepStrictEqual(menu.recommended, [])
    assert.deepStrictEqual(
      menu.groups.map((group) => names(group.items)),
      [["review"]],
    )
  })

  it("labels a group by its kind's plural, its label, else its id, and follows the launchables without kinds", () => {
    const menu = actionsFor(mr42, context({ actionKinds: [] }))
    assert.deepStrictEqual(
      menu.groups.map((group) => [group.kind, group.label]),
      [
        ["agent", literal("agent")],
        ["session", literal("session")],
      ],
    )
    assert.deepStrictEqual(actionsFor(mr42, context()).groups[0]?.label, literal("Sessions"))
  })

  it("keeps an item the dialog settles enabled, and disables a blocked one with its reasons", () => {
    const itemOn = (target: typeof wsApi) =>
      actionsFor(target, context())
        .groups.flatMap((group) => group.items)
        .find((item) => item.subject.name === "isolated")
    // `isolated` needs its name, typed in the dialog.
    assert.isTrue(itemOn(wsApi)?.enabled)
    assert.deepStrictEqual(itemOn(wsApi)?.reasons, [])
    // A folder that is not git takes no isolated copy: nothing in the dialog settles that.
    const blocked = itemOn(wsNotes)
    assert.isFalse(blocked?.enabled)
    assert.isFalse(blocked?.recommended)
    assert.deepStrictEqual(blocked?.reasons, [
      { _tag: "Checkout", reason: { key: "core.launch.notGit", params: { name: "notes" } } },
    ])
  })

  it("recommends enabled items whose stages the target is at, by stage then catalog order", () => {
    const early = launchable("early", {
      bindings: [{ kind: MR, recommendAt: ["review"] }],
    })
    const late = launchable("late", {
      bindings: [{ kind: MR, recommendAt: ["ci_failed"] }],
    })
    const target = mrIn("5", "api", ["ci_failed", "review"])
    const menu = actionsFor(target, context({ launchables: [early, late, fixCi] }))
    assert.deepStrictEqual(names(menu.recommended), ["late", "fix-ci", "early"])
    assert.deepStrictEqual(nextStep(menu)?.subject, menu.recommended[0]?.subject)
    assert.deepStrictEqual(names(menu.recommended.slice(0, 1)), ["late"])
    assert.isTrue(menu.recommended.every((item) => item.recommended && item.enabled))

    const broken = { ...late, issues: [{ code: "x.y" }] }
    const blocked = actionsFor(target, context({ launchables: [broken] }))
    assert.deepStrictEqual(blocked.recommended, [])
    assert.isNull(nextStep(blocked))
  })

  it("names an action by its binding on the kind, and by its resume name once the work began", () => {
    const start = launchable("start", {
      bindings: [
        {
          kind: MR,
          recommendAt: ["review"],
          label: literal("Start"),
          resume: { field: "started", label: literal("Resume") },
        },
      ],
    })
    const fresh = mrIn("5", "api", ["review"])
    const menu = actionsFor(fresh, context({ launchables: [start] }))
    assert.deepStrictEqual(nextStep(menu)?.label, literal("Start"))
    const begun = { ...fresh, values: { ...fresh.values, started: true } }
    assert.deepStrictEqual(
      nextStep(actionsFor(begun, context({ launchables: [start] })))?.label,
      literal("Resume"),
    )
    // Begun, it stays the next step when the target moved on to a stage it is not recommended at.
    const moved = { ...begun, stages: ["draft"] }
    assert.deepStrictEqual(
      nextStep(actionsFor(moved, context({ launchables: [start] })))?.label,
      literal("Resume"),
    )
    // Not begun, it is not.
    assert.isNull(
      nextStep(actionsFor({ ...fresh, stages: ["draft"] }, context({ launchables: [start] }))),
    )
    // Another kind's binding does not rename it.
    assert.deepStrictEqual(labelOn(start, undefined), start.label)
  })

  it("shows the next-step button with the action's own label and icon, its resume name once begun", () => {
    const rebase = launchable("rebase", {
      label: literal("Rebase a branch"),
      button: { label: literal("Rebase"), icon: "git-branch", color: "sky" },
      bindings: [
        {
          kind: MR,
          recommendAt: ["review"],
          label: literal("Rebase now"),
          resume: { field: "started", label: literal("Resume") },
        },
      ],
    })
    const fresh = mrIn("5", "api", ["review"])
    assert.deepStrictEqual(buttonOn(rebase, fresh), {
      label: literal("Rebase"),
      icon: "git-branch",
      color: "sky",
      display: "both",
    })
    // Menus keep its name on the kind.
    assert.deepStrictEqual(
      nextStep(actionsFor(fresh, context({ launchables: [rebase] })))?.label,
      literal("Rebase now"),
    )
    const begun = { ...fresh, values: { ...fresh.values, started: true } }
    assert.deepStrictEqual(buttonOn(rebase, begun), {
      label: literal("Resume"),
      icon: "git-branch",
      color: "sky",
      display: "both",
    })
    // Without a look of its own: its name there, ▶ and violet.
    assert.deepStrictEqual(buttonOn(fixCi, fresh), {
      label: labelOn(fixCi, fresh),
      icon: null,
      color: null,
      display: "both",
    })
    const rocket = launchable("rocket", { button: { icon: "rocket" } })
    assert.deepStrictEqual(buttonOn(rocket, undefined), {
      label: rocket.label,
      icon: "rocket",
      color: null,
      display: "both",
    })
    // Its icon alone, or its label alone: the label stays, to name it.
    const iconOnly = launchable("icon-only", { button: { icon: "rocket", display: "icon" } })
    assert.deepStrictEqual(buttonOn(iconOnly, undefined), {
      label: iconOnly.label,
      icon: "rocket",
      color: null,
      display: "icon",
    })
    const labelOnly = launchable("label-only", { button: { display: "label" } })
    assert.deepStrictEqual(buttonOn(labelOnly, undefined).display, "label")
  })

  it("is empty with nothing to offer", () => {
    const menu = actionsFor(mr42, context({ launchables: [isolated] }))
    assert.deepStrictEqual(menu, { recommended: [], groups: [] })
    assert.isNull(nextStep(menu))
  })
})

describe("isBlocking", () => {
  it("tells blocking needs from those the dialog settles", () => {
    assert.isTrue(isBlocking({ _tag: "Issues", issues: [] }))
    assert.isTrue(isBlocking({ _tag: "Target", role: "target", kind: "gitlab.merge_request" }))
    assert.isFalse(isBlocking({ _tag: "Target", role: "target", kind: "workspace" }))
    assert.isFalse(isBlocking({ _tag: "Input", name: "goal", issue: null }))
    assert.isFalse(isBlocking({ _tag: "Reading", name: "jobs" }))
    assert.isFalse(isBlocking({ _tag: "Workspace", options: ["api", "web"], linked: [] }))
    assert.isTrue(isBlocking({ _tag: "TooMany", role: "target", max: 1 }))
  })
})

describe("recommendRank", () => {
  const binding = { kind: MR, recommendAt: ["pipelineFailed"], recommendIn: ["backend", "mine"] }

  it("ranks a stage first, then a view after every stage, else never", () => {
    assert.strictEqual(
      recommendRank(binding, { stages: ["conflicts", "pipelineFailed"], views: ["mine"] }),
      1,
    )
    assert.strictEqual(recommendRank(binding, { stages: ["ready"], views: ["x", "backend"] }), 1001)
    assert.strictEqual(
      recommendRank(binding, { stages: ["ready"], views: ["other"] }),
      Number.POSITIVE_INFINITY,
    )
    assert.strictEqual(recommendRank(binding, { stages: ["ready"] }), Number.POSITIVE_INFINITY)
    assert.strictEqual(recommendRank(undefined, { stages: [] }), Number.POSITIVE_INFINITY)
  })

  it("ranks a filter the target passes after every view, the first one it names first", () => {
    const withFilters = { ...binding, recommendWhen: ["f2", "f1"] }
    assert.strictEqual(
      recommendRank(withFilters, { stages: ["ready"], views: ["other"], filters: ["f1", "f2"] }),
      2000,
    )
    assert.strictEqual(
      recommendRank(withFilters, { stages: ["ready"], views: ["mine"], filters: ["f1"] }),
      1000,
    )
    assert.strictEqual(
      recommendRank(withFilters, { stages: ["ready"], views: [], filters: ["f3"] }),
      Number.POSITIVE_INFINITY,
    )
  })
})
