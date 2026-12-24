// @vitest-environment happy-dom
import { literal, Refused } from "@daive/sdk/contracts"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { act } from "react"
import type { Batch, Home } from "../src/shared/index.ts"
import { HomePage } from "../src/web/pages/HomePage.tsx"
import {
  cleanUp,
  homeOf,
  live,
  mount,
  named,
  ONTOLOGY,
  press,
  rowOf,
  said,
  settle,
} from "./webPages.tsx"

afterEach(cleanUp)

const on = (home: Partial<Home>, more = {}) =>
  mount(HomePage, { WatchHome: () => live(homeOf(home)), ...more })

const batchOf = (id: string, more: Partial<Batch> = {}): Batch => ({
  id,
  at: Date.now() - 1_000,
  by: "claude",
  session: "s1",
  source: null,
  added: 2,
  changed: 1,
  removed: 0,
  titles: ["Webhooks are sent twice"],
  undone: false,
  ...more,
})

const KEEPER = {
  subject: { kind: "agent", name: "keeper" },
  digest: "d1",
  label: literal("Keep my knowledge"),
  description: literal("Reads what waits."),
  inputs: [],
  outputs: [],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "local",
  tools: ["knowledge.inbox", "knowledge.read_item", "knowledge.write", "knowledge.done"],
  issues: [],
}
const CATALOG = {
  targetKinds: [],
  functions: [],
  operations: [],
  schemas: [],
  stores: [],
  actionKinds: [],
  launchables: [KEEPER],
}
const FOLDER = { id: "api", name: "api", path: "/code/api", available: true, remote: null }

describe("the first page of the base", () => {
  it("says what it needs when no Neo4j is connected", async () => {
    await on({ state: { _tag: "NotConnected" } })
    expect(said()).toContain("docker run")
    expect(said()).toContain("Give its password")
    expect(document.querySelector("input[type=search]")).toBeNull()
  })

  it("says why the base does not answer", async () => {
    await on({ state: { _tag: "Unreachable", message: literal("The password is refused.") } })
    expect(said()).toContain("Neo4j does not answer at http://127.0.0.1:7474")
    expect(said()).toContain("The password is refused.")
  })

  it("asks me to describe what matters first, with Claude or alone", async () => {
    await on({ ontology: { document: null, issues: [], digest: null, file: "/p/o.json" } })
    expect(said()).toContain("Describe what matters")
    expect(named("a", "Create with Claude").getAttribute("href")).toContain("/ontology?claude=1")
    expect(named("a", "Write it myself").getAttribute("href")).toContain("/ontology")
  })

  it("tells a file that does not read from no file at all", async () => {
    await on({
      ontology: {
        document: null,
        issues: [
          { code: "knowledge.ontology.unreadable", params: { reason: "a comma is missing" } },
        ],
        // As the server says it: a file that does not read has no digest to save over.
        digest: null,
        file: "/p/o.json",
      },
    })
    expect(said()).toContain("The ontology does not read")
    expect(said()).toContain("a comma is missing")
    expect(said()).not.toContain("Describe what matters")
  })

  it("says what an ontology that reads has wrong, not that the base is empty", async () => {
    await on({
      ontology: {
        document: ONTOLOGY,
        issues: [{ code: "knowledge.ontology.unknownType", params: { name: "Team" } }],
        digest: "merged",
        file: "/p/o.json",
      },
      counts: {},
      latest: [],
    })
    expect(said()).toContain("The ontology has problems")
    expect(said()).toContain("There is no type Team.")
    expect(said()).not.toContain("Nothing is known yet")
    expect(named("a", "Fix the ontology").getAttribute("href")).toContain("/ontology")
    expect(() => named("button", "Add")).toThrow()
  })

  it("shows the types counted, the latest things and what waits for me", async () => {
    await on({ contradictions: 2, misfits: 1, latest: [rowOf("p1", { title: "Sent twice" })] })
    expect(named("a", "Pitfall 2").getAttribute("href")).toContain("type=Pitfall")
    expect(named("a", "Sent twice").getAttribute("href")).toContain("/t/p1")
    expect(named("a", "2 things contradict each other").getAttribute("href")).toContain(
      "only=contradictions",
    )
    expect(said()).toContain("1 thing no longer fits the ontology")
    expect(said()).not.toContain("Each write of Claude asks me")
  })

  it("says that each write of Claude asks, and where to change it", async () => {
    await on({ writesAlone: false })
    expect(said()).toContain("Each write of Claude asks me")
    expect(named("a", "Open the settings").getAttribute("href")).toContain("knowledge")
  })

  it("undoes a write", async () => {
    const { asked } = await on(
      { batches: [batchOf("b9")] },
      { UndoBatch: () => Effect.succeed({ restored: 3, kept: [] }) },
    )
    expect(said()).toContain("2 added and 1 changed")
    await press("Undo")
    expect(asked("UndoBatch")).toEqual({ _tag: "Batch", id: "b9" })
  })

  it("unfolds to every write that is kept, and counts all those of a session", async () => {
    const batches = Array.from({ length: 30 }, (_, i) =>
      batchOf(`b${i}`, { session: i === 0 || i > 9 ? "s1" : null, undone: i === 29 }),
    )
    await on({ batches })
    const rows = () => document.querySelectorAll("[data-batch]").length
    expect(rows()).toBe(6)
    const menu = named("[data-batch=b0] button", "Undo")
    await act(async () => {
      menu.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
      menu.click()
    })
    await settle()
    expect(said()).toContain("Undo the 20 writes of this session")
    await press("Show more")
    expect(rows()).toBe(26)
    await press("Show more")
    expect(rows()).toBe(30)
    expect(() => named("button", "Show more")).toThrow()
  })

  it("leaves something out of what the agent reads", async () => {
    const { asked } = await on(
      {
        inbox: [
          { id: "session:s2", what: "session", title: "Fix the webhook", at: 1, outside: false },
        ],
      },
      { SkipItem: () => Effect.void },
    )
    if (!said().includes("Fix the webhook")) await press("1 thing for the agent to read")
    await press("Leave Fix the webhook out")
    expect(asked("SkipItem")).toEqual({ id: "session:s2" })
  })

  it("feeds the base with an agent of mine that writes in it", async () => {
    const { asked } = await on(
      {},
      {
        SaveFeeding: () => Effect.void,
        "core.WatchCatalog": () => live(CATALOG),
        "core.WatchWorkspaces": () => live([FOLDER]),
      },
    )
    await press("Set up")
    const dialog = document.querySelector("[role=dialog]") ?? document
    await press("Start feeding", dialog)
    // Only one agent and one workspace may do it: both are picked already.
    expect(asked("SaveFeeding")).toMatchObject({
      feeding: { agent: "keeper", workspace: "api", paused: false },
    })
  })

  const FEEDING = { agent: "keeper", workspace: "api", paused: false, perDay: 5 }

  it("says that the feeding is on only while its agent can start", async () => {
    const feeding = { feeding: FEEDING }
    await on(feeding, { "core.WatchCatalog": () => live(CATALOG) })
    expect(said()).toContain("Keep my knowledge, at most 5 times a day")
    expect(said()).not.toContain("Cannot start")
    await cleanUp()
    const unfit = { ...KEEPER, tools: KEEPER.tools.slice(0, 3) }
    await on(feeding, { "core.WatchCatalog": () => live({ ...CATALOG, launchables: [unfit] }) })
    expect(said()).toContain("Cannot start")
    expect(said()).toContain("This agent is gone, or no longer writes in the base.")
    await cleanUp()
    // Not read yet: nothing is said wrong.
    await on(feeding, { "core.WatchCatalog": () => Stream.never })
    expect(said()).not.toContain("Cannot start")
  })

  it("tells a workspace the agent is not for from no workspace at all", async () => {
    const kept = { ...KEEPER, workspaces: [{ name: "web", path: "/code/web", remote: null }] }
    const open = async (folders: ReadonlyArray<unknown>) => {
      await on(
        {},
        {
          "core.WatchCatalog": () => live({ ...CATALOG, launchables: [kept] }),
          "core.WatchWorkspaces": () => live(folders),
        },
      )
      await press("Set up")
    }
    await open([FOLDER])
    expect(said()).toContain("This agent works in none of the workspaces that are here.")
    await cleanUp()
    await open([])
    expect(said()).toContain("Add a workspace first.")
  })

  it("says why the page cannot be read", async () => {
    await mount(HomePage, {
      WatchHome: () => Stream.fail(new Refused({ message: literal("Nothing answers.") })),
    })
    expect(said()).toContain("Nothing answers.")
  })
})
