// @vitest-environment happy-dom
import {
  type CatalogSnapshot,
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type Launchable,
  literal,
  ME_GRANT,
  Session,
  type SubagentInfo,
  type Workspace,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const SESSION = new Session({
  id: "s1",
  title: "Session s1",
  cwd: "/work/api",
  status: "idle",
  model: null,
  effort: null,
  permissionMode: "default",
  origin: null,
  run: null,
  workspace: "ws",
  worktree: null,
  result: null,
  readOutside: false,
  grant: ME_GRANT,
  createdAt: 0,
  updatedAt: 0,
  started: true,
  live: false,
  pending: [],
  queued: [],
  costUsd: 0,
  lastWords: null,
  lastTool: null,
  context: null,
  receipt: null,
})

const WORKSPACE: Workspace = {
  id: "ws",
  name: "api",
  path: "/work/api",
  kind: "git",
  remote: null,
  defaultBranch: "main",
  available: true,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
}

const action = (kind: string, name: string, label: string): Launchable => ({
  subject: { kind, name },
  digest: "d",
  label: literal(label),
  description: literal(""),
  inputs: [],
  outputs: [],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
  exclusive: false,
  tools: [],
})

const CATALOG: CatalogSnapshot = {
  targetKinds: [],
  actionKinds: [
    { kind: "script", plugin: "scripts", label: literal("Script") },
    { kind: "agent", plugin: "agents", label: literal("Agent"), subagents: true },
  ],
  operations: [],
  functions: [],
  stores: [],
  tools: [],
  launchables: [action("script", "count-open", "Count open"), action("agent", "rebase", "Rebase")],
  unlisted: [],
  schemas: [],
  variables: [],
}

const info = (key: string, label: string, shadowed = false): SubagentInfo => ({
  key,
  subject: { kind: "agent", name: key },
  label: literal(label),
  description: literal(`What ${label} does`),
  target: { kind: "workspace", id: "ws", label: "api" },
  where: { folder: "/work/api", branch: "main", wants: null, apart: false },
  shadowed,
})

afterEach(cleanup)

const typeInto = async (field: HTMLTextAreaElement, text: string) => {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  await act(async () => {
    field.focus()
    setValue?.call(field, text)
    field.setSelectionRange(text.length, text.length)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await act(async () => {
    await new Promise((done) => setTimeout(done, 120))
  })
  await settle()
}

const press = async (target: Element, key: string, init: KeyboardEventInit = {}) => {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }))
  })
  await settle()
}

const mounted = async (offered: () => ReadonlyArray<SubagentInfo>) => {
  const fake = makeFakeDaive()
  fake.answer("ListSessionSubagents", offered)
  await fake.setSessions([SESSION])
  await fake.addEntries("s1", [])
  const page = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
  await fake.emit("WatchCatalog", CATALOG)
  await fake.emit("WatchWorkspaces", [WORKSPACE])
  await fake.emit("WatchSessionTargets", [])
  await fake.emit("WatchRuns", [])
  const field = page.container.querySelector<HTMLTextAreaElement>('[data-composer="s1"]')
  if (field === null) throw new Error("no composer")
  return { fake, page, field }
}

describe("@agent- in the composer", () => {
  it("goes from @agent-reb to the message that names it, from the keyboard alone", async () => {
    const { fake, page, field } = await mounted(() => [
      info("rebase", "Rebase"),
      info("address-threads", "Address threads", true),
    ])
    await typeInto(field, "Rebase it, then rerun the pipeline @agent-")
    const menu = page.container.textContent ?? ""
    assert.include(menu, "Subagents · on this workspace")
    assert.include(menu, "Runs here, inside this conversation")
    assert.include(menu, "Shadowed by a Claude Code agent of the same name")
    const shadowed = [...page.container.querySelectorAll('[role="option"]')].find((one) =>
      (one.textContent ?? "").includes("Address threads"),
    )
    assert.strictEqual(shadowed?.getAttribute("aria-disabled"), "true")

    await typeInto(field, "Rebase it, then rerun the pipeline @agent-reb")
    await press(field, "Enter")
    assert.strictEqual(field.value, "Rebase it, then rerun the pipeline @agent-rebase ")
    assert.isNull(page.container.querySelector('[role="listbox"]'))
    await press(field, "Enter")
    const [sent] = fake.calls("SendToSession") as ReadonlyArray<{ readonly text: string }>
    assert.strictEqual(sent?.text, "Rebase it, then rerun the pipeline @agent-rebase")
  })

  it("never inserts a shadowed one, and says when none works here", async () => {
    const { field } = await mounted(() => [info("address-threads", "Address threads", true)])
    await typeInto(field, "@agent-addr")
    await press(field, "Enter")
    assert.strictEqual(field.value, "@agent-addr")
    await press(field, "Escape")

    const none = await mounted(() => [])
    await typeInto(none.field, "@agent-")
    assert.include(
      none.page.container.textContent ?? "",
      "No agent works on what this session works on.",
    )
  })

  it("@run- lists no agent", async () => {
    const { page, field } = await mounted(() => [])
    await typeInto(field, "@run-")
    const list = page.container.querySelector('[role="listbox"]')?.textContent ?? ""
    assert.include(list, "Count open")
    assert.notInclude(list, "Rebase")
  })
})
