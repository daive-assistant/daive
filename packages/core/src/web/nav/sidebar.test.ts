import type { NavCategory } from "@daive/sdk/contracts"
import type { CoreNavEntry, NavigationEntry } from "@daive/sdk/web"
import { assert, describe, it } from "@effect/vitest"
import { coreNav } from "./sections.ts"
import {
  FOLDED_BY_DEFAULT,
  isCurrent,
  navShapeOf,
  pendingRows,
  readFolded,
  readNavShape,
  type SidebarEntry,
  shownEntries,
  sidebarSections,
  toggleFolded,
} from "./sidebar.ts"

const Icon = () => null
const text = (literal: string) => ({ literal })

const core = (path: string, category: CoreNavEntry["category"], order: number): CoreNavEntry => ({
  label: text(path),
  icon: Icon,
  path,
  category,
  order,
})

const plugin = (id: string, entry: Partial<NavigationEntry> = {}) => ({
  plugin: id,
  value: { label: text(id), icon: Icon, ...entry },
})

/** Each plugin's manifest category; `work` for the others. */
const MANIFESTS: Readonly<Record<string, NavCategory>> = {
  multiplex: "claude",
  agents: "claude",
  forms: "interfaces",
  debug: "contributing",
}
const categoryOf = (id: string): NavCategory => MANIFESTS[id] ?? "work"

const paths = (entries: ReadonlyArray<SidebarEntry>) => entries.map(({ path }) => path)

describe("the sidebar", () => {
  const sections = sidebarSections(
    [
      core("/runs", "claude", 40),
      core("/scripts", "tooling", 40),
      core("/sessions", "claude", 10),
      core("/", "top", 10),
      core("/workspaces", "work", 10),
      core("/settings", "bottom", 30),
      core("/plugins", "bottom", 10),
    ],
    [
      plugin("agents", { order: 30 }),
      plugin("multiplex", { order: 20 }),
      plugin("tie", { category: "claude", order: 10 }),
      plugin("acme"),
      plugin("forms", { path: "/board", category: "tooling" }),
      plugin("debug", { order: 10 }),
    ],
    categoryOf,
  )

  it("keeps Home on top and the core's foot at the bottom, out of any category", () => {
    assert.deepStrictEqual(paths(sections.top), ["/"])
    assert.deepStrictEqual(paths(sections.bottom), ["/plugins", "/settings"])
  })

  it("orders a category by order across the core and the plugins, the core first on a tie", () => {
    assert.deepStrictEqual(paths(sections.claude), [
      "/sessions",
      "/p/tie",
      "/p/multiplex",
      "/p/agents",
      "/runs",
    ])
  })

  it("puts a plugin's entry in its manifest's category, unless the entry names another", () => {
    assert.deepStrictEqual(paths(sections.work), ["/workspaces", "/p/acme"])
    assert.deepStrictEqual(paths(sections.tooling), ["/scripts", "/p/forms/board"])
    assert.deepStrictEqual(paths(sections.interfaces), [])
    assert.deepStrictEqual(paths(sections.contributing), ["/p/debug"])
  })

  it("keeps a plugin out of the core's places, and never loses an entry to a wrong category", () => {
    const placed = sidebarSections(
      [],
      [
        plugin("delta", { path: "/a", category: "top" as NavCategory }),
        plugin("delta", { path: "/b", category: "bottom" as NavCategory }),
        plugin("delta", { path: "/c", category: "nowhere" as NavCategory }),
      ],
      categoryOf,
    )
    assert.deepStrictEqual(placed.top, [])
    assert.deepStrictEqual(placed.bottom, [])
    assert.deepStrictEqual(paths(placed.work), ["/p/delta/a", "/p/delta/b", "/p/delta/c"])
  })

  it("marks an entry current on its route and below, Home on its own only", () => {
    assert.isTrue(isCurrent("/sessions", "/sessions/42"))
    assert.isFalse(isCurrent("/sessions", "/sessionsx"))
    assert.isTrue(isCurrent("/", "/"))
    assert.isFalse(isCurrent("/", "/sessions"))
  })
})

describe("the folded categories", () => {
  it("are Contributing until I choose, then exactly what I chose", () => {
    assert.deepStrictEqual(readFolded(null), FOLDED_BY_DEFAULT)
    assert.deepStrictEqual(FOLDED_BY_DEFAULT, ["contributing"])
    assert.deepStrictEqual(readFolded("[]"), [])
    assert.deepStrictEqual(readFolded('["work","weather","claude"]'), ["claude", "work"])
    assert.deepStrictEqual(readFolded("not json"), FOLDED_BY_DEFAULT)
    assert.deepStrictEqual(readFolded('{"work":true}'), FOLDED_BY_DEFAULT)
  })

  it("fold and unfold one at a time, in the core's order", () => {
    assert.deepStrictEqual(toggleFolded(["contributing"], "contributing"), [])
    assert.deepStrictEqual(toggleFolded(["contributing"], "work"), ["work", "contributing"])
    assert.deepStrictEqual(toggleFolded(["work", "contributing"], "work"), ["contributing"])
  })

  it("show only the entry I am on, so that the page stays in sight", () => {
    const entries = sidebarSections(
      [],
      [plugin("debug"), plugin("devmode", { category: "contributing" })],
      categoryOf,
    ).contributing
    assert.deepStrictEqual(paths(shownEntries(entries, false, "/p/debug")), [
      "/p/debug",
      "/p/devmode",
    ])
    assert.deepStrictEqual(paths(shownEntries(entries, true, "/p/devmode/sessions/1")), [
      "/p/devmode",
    ])
    assert.deepStrictEqual(paths(shownEntries(entries, true, "/sessions")), [])
  })
})

describe("the room kept for the plugins' entries", () => {
  it("counts the entries of each category", () => {
    assert.deepStrictEqual(
      navShapeOf(
        [plugin("a"), plugin("b"), plugin("debug"), plugin("c", { category: "claude" })],
        categoryOf,
      ),
      { work: 2, contributing: 1, claude: 1 },
    )
  })

  it("reads what this browser kept, and nothing else", () => {
    assert.deepStrictEqual(readNavShape('{"work":2,"automations":1}'), { work: 2, automations: 1 })
    assert.deepStrictEqual(readNavShape('{"work":-1,"main":2,"tooling":"2"}'), {})
    assert.deepStrictEqual(readNavShape("not json"), {})
    assert.deepStrictEqual(readNavShape(null), {})
  })

  it("keeps a row for each entry not given yet", () => {
    const remembered = { work: 2, automations: 1 }
    assert.strictEqual(pendingRows(remembered, [], "work", categoryOf), 2)
    assert.strictEqual(pendingRows(remembered, [plugin("a")], "work", categoryOf), 1)
    assert.strictEqual(
      pendingRows(remembered, [plugin("a"), plugin("b"), plugin("c")], "work", categoryOf),
      0,
    )
    assert.strictEqual(pendingRows(remembered, [], "claude", categoryOf), 0)
  })
})

describe("the core's entries", () => {
  it("put Runs after Sessions in Claude, and Automations in their own category", () => {
    const sections = sidebarSections(coreNav, [], () => "work")
    assert.deepStrictEqual(paths(sections.claude), ["/sessions", "/runs"])
    assert.deepStrictEqual(paths(sections.automations), ["/automations"])
  })
})
