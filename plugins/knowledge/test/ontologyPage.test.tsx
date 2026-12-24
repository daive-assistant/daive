// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Queue, Stream } from "effect"
import { act } from "react"
import {
  type Ontology,
  type OntologyDraft,
  type OntologyState,
  ontologyIssues,
} from "../src/shared/index.ts"
import { OntologyPage } from "../src/web/pages/OntologyPage.tsx"
import {
  type Answers,
  cleanUp,
  field,
  homeOf,
  leave,
  live,
  mount,
  named,
  ONTOLOGY,
  press,
  said,
  settle,
  type,
} from "./webPages.tsx"

afterEach(cleanUp)

const HASH = { hash: "#/p/knowledge/ontology" }

const stateOf = (document: Ontology | null, digest: string): OntologyState => ({
  document,
  issues: [],
  digest,
  file: "/data/drafts/ontology.json",
})

/** A server that keeps one draft, as the real one does. */
const serverOf = (more: Answers = {}, home = homeOf()): Answers => {
  let version = 0
  const next = (document: Ontology) => {
    version += 1
    return stateOf(document, `d${version}`)
  }
  return {
    WatchHome: () => live(home),
    WatchDrafts: () => live(null),
    CreateDraft: ({ id, document }) => Effect.succeed({ id, state: next(document) }),
    WriteDraft: ({ document }) => Effect.succeed(next(document)),
    PreviewOntology: () => Effect.succeed({ issues: [], misfits: [], unread: false }),
    SaveOntology: ({ document }) => Effect.succeed(stateOf(document, "o2")),
    ...more,
  }
}

const node = (name: string) => {
  const found = document.querySelector<HTMLElement>(`[data-node="${name}"]`)
  if (found === null) throw new Error(`no ${name}`)
  return found
}
const pick = async (name: string) => {
  await act(async () => node(name).click())
  await settle()
}

describe("the ontology", () => {
  it("shows the types and the relations in words, and writes nothing by opening", async () => {
    const { calls } = await mount(OntologyPage, serverOf(), HASH)
    expect(said()).toContain("What cost us time once.")
    expect(said()).toContain("AFFECTS")
    expect(calls.some((one) => one.tag === "CreateDraft")).toBe(false)
  })

  it("makes a draft at my first change, and a new name reaches the relations", async () => {
    const { asked } = await mount(OntologyPage, serverOf(), HASH)
    await pick("type:Pitfall")
    await type(field("Name"), "known trap")
    expect(said()).toContain("Written KnownTrap")
    await leave(field("Name"))
    const { document: sent } = asked("CreateDraft") as { readonly document: Ontology }
    expect(sent.types.map((one) => one.name)).toEqual(["Issue", "KnownTrap", "Service"])
    expect(sent.relations[0]?.from).toEqual(["KnownTrap"])
  })

  it("leaves the name it had when I type one that is taken", async () => {
    const { calls } = await mount(OntologyPage, serverOf(), HASH)
    await pick("type:Pitfall")
    await type(field("Name"), "Service")
    expect(said()).toContain("Service is taken.")
    await leave(field("Name"))
    expect((field("Name") as HTMLInputElement).value).toBe("Pitfall")
    expect(calls.some((one) => one.tag === "CreateDraft")).toBe(false)
  })

  it("says what would no longer fit before it saves, and sends the new name", async () => {
    const { asked } = await mount(
      OntologyPage,
      serverOf({
        PreviewOntology: () =>
          Effect.succeed({
            issues: [],
            misfits: [
              {
                name: "KnownTrap",
                count: 3,
                issue: { code: "knowledge.thing.missingField", params: { field: "since" } },
              },
            ],
            unread: false,
          }),
      }),
      HASH,
    )
    await pick("type:Pitfall")
    await type(field("Name"), "KnownTrap")
    await leave(field("Name"))
    await press("Review and save")
    expect(asked("PreviewOntology")).toMatchObject({
      renames: [{ what: "type", from: "Pitfall", to: "KnownTrap" }],
    })
    expect(said()).toContain("KnownTrap: 3 no longer fit.")
    expect(said()).toContain("since is missing.")
    const dialog = document.querySelector("[role=dialog]")
    await press("Save the ontology", dialog ?? document)
    expect(asked("SaveOntology")).toMatchObject({
      base: "o1",
      renames: [{ what: "type", from: "Pitfall", to: "KnownTrap" }],
    })
  })

  it("does not go to the review with something to fix", async () => {
    const { calls } = await mount(OntologyPage, serverOf(), HASH)
    await pick("type:Service")
    await type(field("What it is"), "")
    await press("Review and save")
    expect(calls.some((one) => one.tag === "PreviewOntology")).toBe(false)
    expect(said()).toContain("Say what it is")
  })

  it("takes a suggestion in the draft, and says it is dealt with", async () => {
    const home = homeOf({
      suggestions: [
        {
          id: "g1",
          at: 1,
          type: { name: "Runbook", description: "How we fix it." },
          relation: null,
          why: "Three sessions wrote one.",
          session: null,
          trust: "own",
        },
      ],
    })
    const { asked } = await mount(
      OntologyPage,
      serverOf({ DismissSuggestion: () => Effect.void }, home),
      HASH,
    )
    expect(said()).toContain("Three sessions wrote one.")
    await press("Take")
    expect(asked("DismissSuggestion")).toEqual({ id: "g1" })
    expect(node("type:Runbook").getAttribute("aria-pressed")).toBe("true")
    expect(asked("CreateDraft")).toMatchObject({
      document: { types: [{}, {}, {}, { name: "Runbook" }] },
    })
  })

  it("follows what Claude writes, and asks when I changed it too", async () => {
    const draft = await Effect.runPromise(Queue.unbounded<OntologyDraft>())
    const say = async (document: Ontology, digest: string) => {
      await act(async () => {
        Queue.offerUnsafe(draft, {
          _tag: "Draft",
          id: "dr1",
          state: stateOf(document, digest),
          from: "o1",
        })
      })
      await settle()
    }
    const { calls } = await mount(
      OntologyPage,
      serverOf({
        WatchDrafts: () => live("dr1"),
        WatchDraft: () => Stream.fromQueue(draft),
        // Mine stays on its way: Claude writes first.
        WriteDraft: () => Effect.never,
      }),
      HASH,
    )
    const claudes = (name: string): Ontology => ({
      ...ONTOLOGY,
      types: [...ONTOLOGY.types, { name, description: "New." }],
    })
    await say(claudes("Decision"), "c1")
    expect(node("type:Decision")).toBeDefined()
    await pick("type:Service")
    await type(field("What it is"), "What we run in production.")
    await say(claudes("Runbook"), "c2")
    expect(said()).toContain("What we run in production.")
    expect(document.querySelector('[data-node="type:Runbook"]')).toBeNull()
    expect(calls.some((one) => one.tag === "WriteDraft")).toBe(false)
    await press("Take")
    expect(node("type:Runbook")).toBeDefined()
    expect(said()).toContain("What runs.")
  })

  it("says that the ontology changed since the draft was made, even before I opened it", async () => {
    const on = async (from: string | null) => {
      const { asked } = await mount(
        OntologyPage,
        serverOf({
          WatchDrafts: () => live("dr1"),
          WatchDraft: () =>
            live({ _tag: "Draft", id: "dr1", state: stateOf(ONTOLOGY, "d1"), from }),
        }),
        HASH,
      )
      return asked
    }
    await on("before-pull")
    expect(said()).toContain("The ontology changed since this draft was opened.")
    await cleanUp()
    // Made when there was none: a teammate's came since.
    await on(null)
    expect(said()).toContain("The ontology changed since this draft was opened.")
    await cleanUp()
    await on("o1")
    expect(said()).not.toContain("The ontology changed since")
  })

  it("says why the file does not read, and opens no editor over it", async () => {
    const issues = [{ code: "knowledge.ontology.unreadable", params: { reason: "a conflict" } }]
    await mount(
      OntologyPage,
      serverOf({}, homeOf({ ontology: { ...stateOf(null, ""), digest: null, issues } })),
      HASH,
    )
    expect(said()).toContain("a conflict")
    expect(said()).not.toContain("No type yet")
  })

  it("opens an ontology a merge left with problems, to put it right", async () => {
    const merged: Ontology = {
      ...ONTOLOGY,
      types: [...ONTOLOGY.types, { name: "Service", description: "What a teammate wrote." }],
      relations: [
        ...ONTOLOGY.relations,
        { name: "OWNS", description: "Who has it.", from: ["Team"], to: ["Service"] },
      ],
    }
    const { asked } = await mount(
      OntologyPage,
      serverOf(
        {},
        homeOf({ ontology: { ...stateOf(merged, "o1"), issues: ontologyIssues(merged) } }),
      ),
      HASH,
    )
    expect(said()).toContain("What a teammate wrote.")
    await pick("relation:OWNS")
    expect(said()).toContain("There is no type Team.")
    await press("Remove this relation")
    expect((asked("CreateDraft") as { readonly document: Ontology }).document.relations).toEqual(
      ONTOLOGY.relations,
    )
  })

  it("has the things follow a rename whose old name is used again", async () => {
    const { asked } = await mount(OntologyPage, serverOf(), HASH)
    const call = async (from: string, to: string) => {
      await pick(`type:${from}`)
      await type(field("Name"), to)
      await leave(field("Name"))
    }
    await call("Pitfall", "Other")
    await call("Service", "Pitfall")
    await call("Other", "Service")
    await press("Review and save")
    expect(said()).toContain("What became of Pitfall")
    expect(said()).toContain("What became of Service")
    await press("Save the ontology", document.querySelector("[role=dialog]") ?? document)
    expect(asked("SaveOntology")).toMatchObject({
      renames: [
        { what: "type", from: "Service", to: "Pitfall" },
        { what: "type", from: "Pitfall", to: "Service" },
      ],
    })
  })

  it("shows a draft that does not read, with the way to throw it away", async () => {
    const { asked } = await mount(
      OntologyPage,
      serverOf({
        WatchDrafts: () => live("dr1"),
        WatchDraft: () =>
          live({
            _tag: "Draft",
            id: "dr1",
            from: "o1",
            state: {
              ...stateOf(null, "x"),
              issues: [
                { code: "knowledge.ontology.unreadable", params: { reason: "half written" } },
              ],
            },
          }),
        DiscardDraft: () => Effect.void,
      }),
      HASH,
    )
    expect(said()).toContain("The draft does not read")
    expect(said()).toContain("half written")
    await press("Discard the draft")
    const dialog = document.querySelector("[role=alertdialog], [role=dialog]")
    await press("Discard the draft", dialog ?? document)
    expect(asked("DiscardDraft")).toEqual({ id: "dr1" })
  })

  it("starts from nothing without an ontology", async () => {
    await mount(
      OntologyPage,
      serverOf({}, homeOf({ ontology: { ...stateOf(null, ""), digest: null } })),
      HASH,
    )
    expect(said()).toContain("No type yet")
    expect(named("button", "Add a relation").getAttribute("aria-disabled")).toBe("true")
  })
})
