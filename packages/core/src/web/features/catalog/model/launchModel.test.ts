import {
  type CatalogSnapshot,
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type GateRun,
  hintOfWorkspace,
  type Launchable,
  LaunchMessages,
  type LaunchPlan,
  type LaunchRequest,
  literal,
  NEW_SESSION,
  type Need,
  NO_CHOICES,
  plan,
  type QueueView,
  type Workspace,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { CatalogWebMessages } from "../messages.ts"
import {
  actionableNeeds,
  actionDefOf,
  batchNeedsOf,
  batchRowOf,
  batchStartOf,
  besidesFooter,
  checkoutText,
  choicesOf,
  chooseInto,
  definitionIssuesOf,
  fieldIssuesOf,
  firstWorkspaceOf,
  kindLabelOf,
  menuContextOf,
  moreSummaryOf,
  needTexts,
  openingOf,
  opensPage,
  opensSession,
  outsideInputsOf,
  paletteLaunchables,
  picksWorkspace,
  placementOf,
  queueStartOf,
  queueStartWith,
  readinessOf,
  readsToStart,
  routeAfterLaunch,
  sessionNamePlaceholder,
  shownNeeds,
  splitMore,
  startOfLaunch,
  typedInputsOf,
  valuesOf,
  workspaceOptions,
} from "./launchModel.ts"

const text = CatalogWebMessages.text

const launchable: Launchable = {
  subject: { kind: "helper", name: "fix-ci" },
  digest: "d",
  label: literal("Fix CI"),
  description: literal(""),
  inputs: [
    { name: "note", type: "string", label: literal("Note") },
    { name: "log", type: "text", label: literal("Log") },
  ],
  outputs: [],
  bindings: [{ kind: "forge.merge_request" }],
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
  exclusive: true,
  tools: ["forge.read"],
}

const catalog: CatalogSnapshot = {
  targetKinds: [],
  actionKinds: [{ kind: "helper", plugin: "helpers", label: literal("Helper"), opensPage: true }],
  operations: [],
  functions: [],
  stores: [],
  tools: [],
  launchables: [launchable],
  unlisted: [],
  schemas: [],
  variables: [],
}

const workspace = (id: string): Workspace => ({
  id,
  name: id.toUpperCase(),
  path: `/tmp/${id}`,
  kind: "git",
  remote: null,
  defaultBranch: "main",
  available: true,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
})

const emptyPlan: LaunchPlan = {
  role: "target",
  inputs: [],
  placement: null,
  needs: [],
  reads: [],
  readsOutside: false,
  seen: null,
  request: null,
}

const request: LaunchRequest = {
  subject: launchable.subject,
  targets: {},
  inputs: { note: "x" },
  workspace: "api",
  seen: "s",
}

describe("launchModel", () => {
  it("plans the menus with the catalog's kinds, actions and the workspaces", () => {
    const context = menuContextOf(catalog, [workspace("api")])
    expect(context.launchables).toBe(catalog.launchables)
    // An action its kind does not list is in no menu, wherever they are drawn.
    const unlisted = { ...launchable, subject: { kind: "helper", name: "draft" } }
    expect(
      menuContextOf({ ...catalog, launchables: [], unlisted: [unlisted] }, []).launchables,
    ).toEqual([])
    expect(context.actionKinds).toBe(catalog.actionKinds)
    expect(context.workspaces.map((one) => one.id)).toEqual(["api"])
  })

  it("starts from nothing, from what a run confirmed, or from what a plugin gives", () => {
    expect(choicesOf(undefined)).toBe(NO_CHOICES)
    expect(choicesOf(request)).toEqual({ inputs: { note: "x" }, workspace: "api" })
    expect(choicesOf({ inputs: { name: "debug-f2" } })).toEqual({
      inputs: { name: "debug-f2" },
      workspace: null,
    })
    expect(choicesOf({})).toEqual(NO_CHOICES)
  })

  it("leaves the queue as the dialog was opened to, unless I ask to start now", () => {
    const notBefore = { _tag: "NotBefore", at: 5_000 } as const
    expect(startOfLaunch(undefined, undefined)).toBeUndefined()
    expect(startOfLaunch(undefined, notBefore)).toEqual(notBefore)
    expect(startOfLaunch({ _tag: "Now", over: false }, notBefore)).toEqual({
      _tag: "Now",
      over: false,
    })
    expect(queueStartWith(notBefore, { _tag: "Now" }, 1_000)).toEqual({
      _tag: "NotBefore",
      at: 5_000,
    })
    expect(queueStartWith(notBefore, { _tag: "Now" }, 6_000)).toEqual({ _tag: "Now" })
    expect(queueStartWith(undefined, null, 1_000)).toBeNull()
    expect(queueStartWith({ _tag: "InTurn" }, { _tag: "InLine", position: 2 }, 1_000)).toEqual({
      _tag: "InLine",
      position: 2,
    })
  })

  it("starts each read once", () => {
    const read = { _tag: "Field" as const, target: { kind: "k", id: "1" }, field: "jobs" }
    const plan = { ...emptyPlan, reads: [read] }
    expect(readsToStart(plan, {})).toEqual([read])
    expect(readsToStart(plan, { "f:k:1:jobs": { _tag: "Pending" } })).toEqual([])
  })

  it("says each need once, in the planner's order, with the input's label", () => {
    expect(
      needTexts(
        [
          { _tag: "Input", name: "note", issue: null },
          { _tag: "Input", name: "note", issue: { code: "core.value.notUrl" } },
          { _tag: "Reading", name: "note" },
          { _tag: "TooMany", role: "target", max: 3 },
          { _tag: "Changed" },
          { _tag: "NoWorkspace", reason: literal("nowhere") },
          { _tag: "Target", role: "target", kind: "forge.merge_request" },
          {
            _tag: "Busy",
            run: "r1",
            target: { kind: "forge.merge_request", id: "1", label: "team/api!1" },
          },
        ],
        launchable,
        catalog,
      ),
    ).toEqual([
      text("need.input", { input: literal("Note") }),
      text("need.reading", { input: literal("Note") }),
      text("need.tooMany", { max: 3 }),
      text("need.changed"),
      literal("nowhere"),
      text("need.target", { kind: literal("forge.merge_request") }),
      LaunchMessages.text("busy", { target: "team/api!1" }),
    ])
  })

  it("keeps a field's issue on the field", () => {
    const plan: LaunchPlan = {
      ...emptyPlan,
      inputs: [
        {
          name: "note",
          value: "",
          source: "target",
          state: "missing",
          trust: "own",
          note: literal("could not read"),
        },
      ],
      needs: [{ _tag: "Input", name: "note", issue: null }],
    }
    expect(fieldIssuesOf(plan)).toEqual({ note: literal("could not read") })
    expect(valuesOf(plan)).toEqual({ note: "" })
  })

  it("says where it runs", () => {
    expect(checkoutText({ _tag: "Main" })).toEqual(text("checkout.main"))
    expect(checkoutText({ _tag: "Isolated", name: "fix", branch: "fix", base: null })).toEqual(
      text("checkout.isolated", { branch: "fix" }),
    )
    expect(checkoutText({ _tag: "Isolated", name: "fix", branch: "fix", base: "main" })).toEqual(
      text("checkout.isolatedFrom", { branch: "fix", base: "main" }),
    )
    expect(
      placementOf(
        { workspace: "api", checkout: { _tag: "Branch", branch: "b" }, path: "/tmp/api" },
        [workspace("api")],
      ),
    ).toEqual({
      workspace: "API",
      checkout: text("checkout.branch", { branch: "b" }),
      path: "/tmp/api",
    })
    expect(placementOf(null, [])).toBeNull()
  })

  it("offers the linked workspaces first", () => {
    expect(
      workspaceOptions({ _tag: "Workspace", options: ["api", "web"], linked: ["web"] }, [
        workspace("api"),
      ]),
    ).toEqual([
      { value: "web", label: "web", linked: true },
      { value: "api", label: "API", linked: false },
    ])
  })

  it("picks a workspace as the target of an action that launches from one", () => {
    expect(picksWorkspace(launchable)).toBe(false)
    expect(
      picksWorkspace({ ...launchable, bindings: [{ kind: "workspace" }, { kind: "*" }] }),
    ).toBe(true)
    // No binding is the implicit workspace one.
    expect(picksWorkspace({ ...launchable, bindings: [] })).toBe(true)
  })

  it("offers the palette the actions that launch from a workspace, have no issue and are not New session", () => {
    const onWorkspace = { ...launchable, subject: { kind: "helper", name: "tidy" }, bindings: [] }
    const broken = {
      ...onWorkspace,
      subject: { kind: "helper", name: "broken" },
      issues: [{ code: "core.binding.fieldUnknown" }],
    }
    const newSession = { ...onWorkspace, subject: NEW_SESSION }
    const isolated = { ...onWorkspace, subject: { kind: "session", name: "isolated" } }
    const only = (name: string) => ({
      ...onWorkspace,
      subject: { kind: "helper", name },
      workspaces: [hintOfWorkspace(workspace(name))],
    })
    expect(
      paletteLaunchables(
        [launchable, onWorkspace, broken, newSession, isolated, only("web"), only("gone")],
        [workspace("web")],
      ).map(({ subject }) => subject.name),
    ).toEqual(["tidy", "isolated", "web"])
  })

  it("opens a target found by its reference on its page, else outside, else on its actions", () => {
    const found = {
      ref: { kind: "forge.merge_request", id: "42" },
      label: "api!42",
      title: "Fix the login",
      url: "https://forge.test/api/42",
      href: "/p/forge/merge-requests/42",
      stages: [],
    }
    expect(openingOf(found)).toEqual({ _tag: "Page", href: "/p/forge/merge-requests/42" })
    expect(openingOf({ ...found, href: null })).toEqual({
      _tag: "Outside",
      url: "https://forge.test/api/42",
    })
    expect(openingOf({ ...found, href: null, url: null })).toEqual({
      _tag: "Actions",
      target: found.ref,
    })
  })

  it("picks the last workspace launched on, else the only one available", () => {
    const gone = { ...workspace("old"), available: false }
    expect(firstWorkspaceOf([workspace("api"), workspace("web")], "web")).toBe("web")
    expect(firstWorkspaceOf([workspace("api"), workspace("web")], "nope")).toBeNull()
    expect(firstWorkspaceOf([workspace("api"), gone], null)).toBe("api")
    expect(firstWorkspaceOf([workspace("api"), gone], "old")).toBe("api")
    expect(firstWorkspaceOf([], null)).toBeNull()
  })

  it("says the reason the footer gives once, not again above it", () => {
    const target = text("need.target", { kind: literal("Merge request") })
    const changed = text("need.changed")
    expect(besidesFooter([target, changed], { _tag: "Blocked", reason: target })).toEqual([changed])
    expect(besidesFooter([target], { _tag: "Ready" })).toEqual([target])
  })

  it("does not say in words the needs it asks with a control, nor a busy target", () => {
    const needs: ReadonlyArray<Need> = [
      { _tag: "Target", role: "target", kind: "workspace" },
      { _tag: "Workspace", options: ["api"], linked: [] },
      { _tag: "Input", name: "note", issue: null },
      { _tag: "Reading", name: "note" },
      { _tag: "Busy", run: "r1", target: { kind: "k", id: "1", label: "one" } },
      { _tag: "Changed" },
    ]
    expect(shownNeeds(needs, true).map((need) => need._tag)).toEqual(["Changed"])
    expect(shownNeeds(needs, false).map((need) => need._tag)).toEqual(["Target", "Changed"])
  })

  it("says it is ready, what is missing in a few words, or the first reason it is blocked", () => {
    expect(readinessOf({ ...emptyPlan, request }, launchable, catalog)).toEqual({ _tag: "Ready" })
    expect(
      readinessOf(
        {
          ...emptyPlan,
          needs: [
            { _tag: "Input", name: "note", issue: null },
            { _tag: "Reading", name: "log" },
            { _tag: "Workspace", options: ["api"], linked: [] },
            { _tag: "Target", role: "target", kind: "workspace" },
          ],
        },
        launchable,
        catalog,
      ),
    ).toEqual({
      _tag: "Missing",
      items: [
        literal("Note"),
        text("missing.reading", { input: literal("Log") }),
        text("missing.workspace"),
      ],
    })
    expect(
      readinessOf(
        {
          ...emptyPlan,
          needs: [
            { _tag: "Input", name: "note", issue: null },
            { _tag: "Checkout", reason: literal("No branch.") },
          ],
        },
        launchable,
        catalog,
      ),
    ).toEqual({ _tag: "Blocked", reason: literal("No branch.") })
    expect(
      readinessOf(
        { ...emptyPlan, needs: [{ _tag: "Target", role: "target", kind: "forge.merge_request" }] },
        launchable,
        catalog,
      ),
    ).toEqual({
      _tag: "Blocked",
      reason: text("need.target", { kind: literal("forge.merge_request") }),
    })
    expect(readinessOf(emptyPlan, launchable, catalog)).toEqual({
      _tag: "Blocked",
      reason: text("refused"),
    })
  })

  it("rebuilds the definition a kind's preview reads", () => {
    const def = actionDefOf(launchable)
    expect(def.name).toBe("fix-ci")
    expect(def.inputs).toBe(launchable.inputs)
    expect(def.exclusive).toBe(true)
    expect(def.tools).toEqual(["forge.read"])
    expect(Object.hasOwn(actionDefOf({ ...launchable, exclusive: false }), "exclusive")).toBe(false)
  })

  it("names the kind of what is launched, a session's before the catalog is read", () => {
    expect(kindLabelOf(catalog, launchable.subject)).toEqual(literal("Helper"))
    expect(kindLabelOf(null, NEW_SESSION)).toEqual(text("kind.session"))
    expect(kindLabelOf(null, { kind: "other", name: "x" })).toEqual(literal("other"))
  })

  it("knows what opens a session and what leads to a page", () => {
    expect(opensSession(NEW_SESSION)).toBe(true)
    expect(opensSession(launchable.subject)).toBe(false)
    expect(opensPage(catalog, launchable.subject)).toBe(true)
    expect(opensPage(catalog, NEW_SESSION)).toBe(false)
  })

  it("names the inputs that read text written by others", () => {
    const plan: LaunchPlan = {
      ...emptyPlan,
      readsOutside: true,
      inputs: [
        { name: "note", value: "x", source: "typed", state: "ready", trust: "own", note: null },
        { name: "log", value: "y", source: "target", state: "ready", trust: "outside", note: null },
      ],
    }
    expect(outsideInputsOf(plan, launchable)).toEqual([literal("Log")])
  })
})

describe("sessionNamePlaceholder", () => {
  it("names an unnamed session after its folder, never a new copy or another action", () => {
    const main = { workspace: "api", checkout: { _tag: "Main" }, path: "/code/api" } as const
    expect(sessionNamePlaceholder(NEW_SESSION, main)).toBe("api")
    const existing = {
      workspace: "api",
      checkout: { _tag: "Existing", path: "/code/api/.claude/worktrees/AMP-12", branch: "amp-12" },
      path: "/code/api/.claude/worktrees/AMP-12/",
    } as const
    expect(sessionNamePlaceholder(NEW_SESSION, existing)).toBe("AMP-12")
    const copy = {
      workspace: "api",
      checkout: { _tag: "Isolated", name: "x", branch: "x", base: null },
      path: "/code/api/.claude/worktrees/x",
    } as const
    expect(sessionNamePlaceholder(NEW_SESSION, copy)).toBeNull()
    expect(sessionNamePlaceholder(NEW_SESSION, null)).toBeNull()
    expect(sessionNamePlaceholder(launchable.subject, main)).toBeNull()
  })
})

describe("definitionIssuesOf and actionableNeeds", () => {
  it("keeps the issues apart and the needs with something to do; a busy target is the queue's", () => {
    const issue = { code: "core.binding.fieldUnknown" }
    const busy: Need = { _tag: "Busy", run: "r1", target: { kind: "k", id: "1", label: "one" } }
    const needs: ReadonlyArray<Need> = [
      { _tag: "Issues", issues: [issue] },
      { _tag: "Input", name: "iid", issue: null },
      { _tag: "Workspace", options: [], linked: [] },
      { _tag: "NoWorkspace", reason: literal("none") },
      busy,
    ]
    expect(definitionIssuesOf(needs)).toEqual([issue])
    expect(actionableNeeds(needs).map((need) => need._tag)).toEqual(["NoWorkspace"])
  })
})

describe("queueStartOf", () => {
  const NOW = 50_000_000
  const MINUTE = 60_000
  const here = { workspace: "api", checkout: { _tag: "Main" as const }, path: "/w/api" }
  const mr = { "forge.merge_request": [{ kind: "forge.merge_request", id: "7" }] }
  const gate = (id: string, more: Partial<GateRun>): GateRun => ({
    id,
    parent: null,
    kind: "helper",
    subject: "helper:other",
    status: "running",
    createdAt: NOW - 10 * MINUTE,
    startedAt: NOW - 5 * MINUTE,
    updatedAt: NOW - 5 * MINUTE,
    alone: false,
    claims: { folder: null, target: null, claude: false },
    hold: null,
    ...more,
  })
  const queueOf = (runs: ReadonlyArray<GateRun>, atOnce = 2): QueueView => ({
    state: {
      runs,
      kinds: ["helper"],
      limits: {
        atOnce,
        aloneAtOnce: 1,
        paused: false,
        alonePaused: false,
        quotaUntil: null,
        quotaYield: null,
      },
    },
    typicalMs: { "helper:other": 10 * MINUTE, "helper:fix-ci": 10 * MINUTE },
    ready: true,
  })

  it("starts now when a place is free and nothing it takes is held", () => {
    expect(queueStartOf(queueOf([]), launchable, here, mr, NOW, false)).toEqual({ _tag: "Now" })
  })

  it("starts after the run that holds its folder or its target", () => {
    const folder = gate("w", { claims: { folder: "api", target: null, claude: false } })
    expect(queueStartOf(queueOf([folder]), launchable, here, mr, NOW, false)).toEqual({
      _tag: "After",
      run: "w",
      folder: "api",
    })
    const target = gate("t", {
      subject: "helper:fix-ci",
      claims: { folder: "web", target: "helper:fix-ci@forge.merge_request:7", claude: false },
    })
    expect(queueStartOf(queueOf([target]), launchable, here, mr, NOW, false)).toMatchObject({
      _tag: "After",
      run: "t",
    })
  })

  it("waits for a place at the end of Up next, around when one frees", () => {
    const full = [gate("w1", {}), gate("w2", {})]
    expect(queueStartOf(queueOf(full), launchable, here, mr, NOW, false)).toEqual({
      _tag: "Around",
      at: NOW + 5 * MINUTE,
      position: 1,
    })
  })

  it("waits for Claude's limit to reset when its kind opens a session, and only then", () => {
    const reached = queueOf([])
    const view = {
      ...reached,
      state: {
        ...reached.state,
        limits: { ...reached.state.limits, quotaUntil: NOW + 30 * MINUTE },
      },
    }
    expect(queueStartOf(view, launchable, here, mr, NOW, true)).toEqual({
      _tag: "Around",
      at: NOW + 30 * MINUTE,
      position: 1,
    })
    expect(queueStartOf(view, launchable, here, mr, NOW, false)).toEqual({ _tag: "Now" })
  })
})

describe("routeAfterLaunch", () => {
  it("goes to the session the launch opened, else to its run", () => {
    expect(routeAfterLaunch(undefined, "r1", "s1")).toBe("/sessions/s1")
    expect(routeAfterLaunch("open", "r1", null)).toBe("/runs/r1")
  })

  it("goes to the page of Daive the run gave, never elsewhere", () => {
    expect(routeAfterLaunch("open", "r1", null, "/p/x?folder=%2Fa")).toBe("/p/x?folder=%2Fa")
    expect(routeAfterLaunch("open", "r1", null, "//elsewhere.example")).toBe("/runs/r1")
    expect(routeAfterLaunch("open", "r1", null, "https://elsewhere.example")).toBe("/runs/r1")
  })

  it("goes nowhere when the caller asked to stay", () => {
    expect(routeAfterLaunch("stay", "r1", "s1")).toBeNull()
    expect(routeAfterLaunch("stay", "r1", null, "/p/x")).toBeNull()
  })
})

describe("a batch", () => {
  const NOW = 50_000_000
  const MINUTE = 60_000
  const here = { workspace: "api", checkout: { _tag: "Main" as const }, path: "/w/api" }
  const mrOf = (id: string) => ({ "forge.merge_request": [{ kind: "forge.merge_request", id }] })
  const bound: Launchable = {
    ...launchable,
    bindings: [{ kind: "forge.merge_request", inputs: { log: { from: "target", field: "log" } } }],
  }

  it("asks once for all only what no binding of the targets' kind fills", () => {
    expect([...typedInputsOf(bound, "forge.merge_request")]).toEqual(["note"])
    expect([...typedInputsOf(launchable, "forge.merge_request")]).toEqual(["note", "log"])
  })

  it("says how each target stands: ready, reading, or the first thing of its own it needs", () => {
    const typed = new Set(["note"])
    const row = (needs: ReadonlyArray<Need>, ready = false) =>
      batchRowOf({ ...emptyPlan, needs, request: ready ? request : null }, bound, catalog, typed)
    expect(row([], true)).toEqual({ _tag: "Ready" })
    // Waiting only for what I type for all: ready, the footer says what is missing.
    expect(row([{ _tag: "Input", name: "note", issue: null }])).toEqual({ _tag: "Ready" })
    expect(row([{ _tag: "Reading", name: "log" }])).toEqual({ _tag: "Reading" })
    const reason = literal("its source was deleted")
    expect(
      row([
        { _tag: "Input", name: "note", issue: null },
        { _tag: "Checkout", reason },
      ]),
    ).toEqual({ _tag: "Needs", need: { _tag: "branch" }, why: reason })
    expect(
      batchNeedsOf([
        { _tag: "Ready" },
        { _tag: "Needs", need: { _tag: "branch" }, why: null },
        { _tag: "Needs", need: { _tag: "unreadable" }, why: null },
        { _tag: "Needs", need: { _tag: "branch" }, why: reason },
      ]),
    ).toEqual([
      { need: { _tag: "branch" }, n: 2 },
      { need: { _tag: "unreadable" }, n: 1 },
    ])
  })

  it("starts its first run now and its last after the others, one folder after the other", () => {
    const empty: QueueView = {
      state: {
        runs: [],
        kinds: ["helper"],
        limits: {
          atOnce: 4,
          aloneAtOnce: 3,
          paused: false,
          alonePaused: false,
          quotaUntil: null,
          quotaYield: null,
        },
      },
      typicalMs: { "helper:fix-ci": 10 * MINUTE },
      ready: true,
    }
    const three = ["1", "2", "3"].map((id) => ({ placement: here, targets: mrOf(id) }))
    // All three write in the folder of `api`: each starts when the one before it ends.
    expect(batchStartOf(empty, launchable, three, NOW, false)).toEqual({
      first: NOW,
      last: NOW + 20 * MINUTE,
    })
    expect(batchStartOf({ ...empty, typicalMs: {} }, launchable, three, NOW, false)).toEqual({
      first: NOW,
      last: null,
    })
  })
})

describe("the inputs under More, and what a preview chooses", () => {
  const loop: Launchable = {
    ...launchable,
    subject: { kind: "helper", name: "loop" },
    bindings: [],
    inputs: [
      { name: "goal", type: "text", label: literal("Goal") },
      { name: "until", type: "string", label: literal("Until"), required: false },
      { name: "rounds", type: "number", label: literal("Rounds"), more: true, default: 20 },
      {
        name: "mode",
        type: { choice: ["default", "acceptEdits"] },
        label: literal("Permission mode"),
        more: true,
        choiceLabels: { acceptEdits: literal("Accept edits") },
      },
      { name: "isolated", type: "boolean", label: literal("Its own copy"), more: true },
      { name: "note", type: "string", label: literal("Note"), more: true, required: false },
    ],
  }
  const fields = loop.inputs.map((one) => ({ name: one.name }))

  it("folds the inputs marked more, each part in its order", () => {
    const { shown, more } = splitMore(loop, fields)
    expect(shown.map((one) => one.name)).toEqual(["goal", "until"])
    expect(more.map((one) => one.name)).toEqual(["rounds", "mode", "isolated", "note"])
    // An action with none folds nothing.
    expect(splitMore(launchable, [{ name: "note" }, { name: "log" }]).more).toEqual([])
  })

  it("says the values under More while folded, an empty one left out", () => {
    const { more } = splitMore(loop, fields)
    expect(
      moreSummaryOf(loop, more, { rounds: 20, mode: "acceptEdits", isolated: false, note: "" }),
    ).toEqual([20, literal("Accept edits"), text("more.off", { label: literal("Its own copy") })])
    expect(moreSummaryOf(loop, more, { rounds: 20, isolated: null })).toEqual([
      20,
      text("more.off", { label: literal("Its own copy") }),
    ])
    expect(moreSummaryOf(loop, more, { mode: "default", isolated: true, note: "x" })).toEqual([
      literal("default"),
      text("more.on", { label: literal("Its own copy") }),
      literal("x"),
    ])
  })

  it("merges what a preview chooses into the draft, and the plan is computed again from it", () => {
    const choices = { inputs: { goal: "Make the tests pass", until: "" }, workspace: "api" }
    const chosen = chooseInto(choices, { until: "# failed = 0" })
    expect(chosen).toEqual({
      inputs: { goal: "Make the tests pass", until: "# failed = 0" },
      workspace: "api",
    })
    // The card's draft keeps what else it holds.
    expect(chooseInto({ inputs: {}, note: "why", targets: [] }, { rounds: 5 })).toEqual({
      inputs: { rounds: 5 },
      note: "why",
      targets: [],
    })
    const planOf = (inputs: typeof choices) =>
      plan({ launchable: loop, targets: [], kinds: [], workspaces: [], reads: {}, choices: inputs })
    const until = (inputs: typeof choices) =>
      planOf(inputs).inputs.find((one) => one.name === "until")
    expect(until(choices)?.value).not.toBe("# failed = 0")
    expect(until(chosen)).toMatchObject({ value: "# failed = 0", source: "typed" })
  })
})
