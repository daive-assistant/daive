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

const action = (name: string, label: string): Launchable => ({
  subject: { kind: "script", name },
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

const catalogOf = (launchables: ReadonlyArray<Launchable>): CatalogSnapshot => ({
  targetKinds: [
    {
      kind: "workspace",
      plugin: "core",
      label: literal("Workspace"),
      plural: literal("Workspaces"),
      fields: [],
      stages: [],
      hasBranch: true,
      parses: false,
      events: [],
      views: [],
    },
  ],
  actionKinds: [{ kind: "script", plugin: "scripts", label: literal("Script") }],
  operations: [],
  functions: [],
  stores: [],
  tools: [],
  launchables,
  schemas: [],
  variables: [],
  unlisted: [action("test-of-it", "A test")],
})

afterEach(cleanup)

/** Types `text` into the field, the caret at its end. */
const typeInto = async (field: HTMLTextAreaElement, text: string) => {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  await act(async () => {
    field.focus()
    setValue?.call(field, text)
    field.setSelectionRange(text.length, text.length)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  // The list reads the word once typing pauses.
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

/** The session page on a fake Daive whose catalog holds `launchables`. */
const mounted = async (launchables: ReadonlyArray<Launchable>) => {
  const fake = makeFakeDaive()
  // The session's workspace, read as the card plans on it.
  fake.answer("ListTargets", () => [
    {
      _tag: "Found",
      snapshot: {
        ref: { kind: "workspace", id: "ws" },
        label: "api",
        title: "api",
        url: null,
        href: null,
        stages: [],
        name: "api",
        branch: null,
        values: {},
        workspace: { _tag: "Found", workspace: "ws" },
        readAt: 0,
      },
    },
  ])
  await fake.setSessions([SESSION])
  await fake.addEntries("s1", [])
  const page = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
  await fake.emit("WatchCatalog", catalogOf(launchables))
  await fake.emit("WatchWorkspaces", [WORKSPACE])
  await fake.emit("WatchSessionTargets", [])
  await fake.emit("WatchRuns", [])
  const field = page.container.querySelector<HTMLTextAreaElement>('[data-composer="s1"]')
  if (field === null) throw new Error("no composer")
  return { fake, page, field }
}

describe("@run- in the composer", () => {
  it("launches from the keyboard alone, from @ to the run, without leaving the page", async () => {
    const { fake, page, field } = await mounted([action("count-open", "Count open")])
    await typeInto(field, "Look at it @run-")
    const list = page.container.querySelector('[role="listbox"]')
    assert.include(list?.textContent ?? "", "Count open")
    assert.notInclude(list?.textContent ?? "", "A test")
    // Enter takes it: the word leaves the message, my text stays, the card opens with the focus.
    await press(field, "Enter")
    assert.strictEqual(field.value, "Look at it ")
    const card = page.container.querySelector<HTMLElement>(
      'section[aria-label="Launch · Count open"]',
    )
    assert.isNotNull(card)
    assert.strictEqual(document.activeElement, card)
    assert.include(card?.textContent ?? "", "Wake Claude when it ends")
    fake.answer("Launch", () => ({ run: { id: "run-1" } }))
    if (card !== null) await press(card, "Enter", { metaKey: true })
    const [sent] = fake.calls("Launch") as ReadonlyArray<{
      readonly request: { readonly session?: string; readonly subject: unknown }
      readonly tell?: string
    }>
    assert.strictEqual(sent?.tell, "next")
    assert.strictEqual(sent?.request.session, "s1")
    assert.deepStrictEqual(sent?.request.subject, { kind: "script", name: "count-open" })
    // The card gives way to the run, and the focus goes back to the composer.
    assert.isNull(page.container.querySelector('section[aria-label="Launch · Count open"]'))
    assert.strictEqual(document.activeElement, field)
  })

  it("says there is no action yet, and closes on Escape without launching", async () => {
    const { fake, page, field } = await mounted([])
    await typeInto(field, "@run-")
    assert.include(page.container.textContent ?? "", "No action yet.")
    await typeInto(field, "@run-deplo")
    assert.include(page.container.textContent ?? "", "No action matches “deplo”.")
    await press(field, "Escape")
    assert.isNull(page.container.querySelector('[role="listbox"]'))
    assert.lengthOf(fake.calls("Launch"), 0)
  })
})
