// @vitest-environment happy-dom
import { literal, Refused } from "@daive/sdk/contracts"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { act } from "react"
import type { Ontology } from "../src/shared/index.ts"
import { NewThingPage } from "../src/web/pages/NewThingPage.tsx"
import { ThingPage } from "../src/web/pages/ThingPage.tsx"
import {
  type Answers,
  choose,
  cleanUp,
  field,
  homeOf,
  live,
  mount,
  named,
  ONTOLOGY,
  pageOf,
  press,
  rowOf,
  said,
  type,
} from "./webPages.tsx"

afterEach(cleanUp)

const options = () =>
  [...document.querySelectorAll("[role=option]")].map((one) => one.textContent ?? "")
const waitForList = () => act(async () => new Promise((done) => setTimeout(done, 300)))

const PARAMS = { params: { id: "p1" } }
const base = (more: Answers = {}, view: unknown = pageOf()): Answers => ({
  WatchHome: () => live(homeOf()),
  WatchThing: () => live(view),
  ListAround: () => Effect.succeed(pageOf().around),
  ...more,
})

describe("a thing", () => {
  it("shows its text, its fields, its proof and what it is related to", async () => {
    await mount(ThingPage, base(), PARAMS)
    expect(named("h1", "Webhooks are sent twice")).toBeDefined()
    expect(document.querySelector("strong")?.textContent).toBe("first")
    expect(said()).toContain("Severity")
    expect(said()).toContain("high")
    expect(said()).toContain("Written by Claude")
    expect(said()).toContain("it retries after ten seconds")
    const affects = document.querySelector('[data-relations="out:AFFECTS"]')
    expect(affects?.textContent).toContain("Billing")
    // What it contradicts is on top, and not one relation among others.
    expect(said()).toContain("Something says otherwise")
    expect(document.querySelector('[data-relations="in:CONTRADICTS"]')).toBeNull()
  })

  it("is changed in place, whole", async () => {
    const { asked } = await mount(
      ThingPage,
      base({ SaveThing: () => Effect.succeed("p1") }),
      PARAMS,
    )
    await press("Edit")
    expect(said()).toContain("Once I save it, it is mine")
    await type(field("Title"), "Webhooks may be sent twice")
    await press("Save")
    expect(asked("SaveThing")).toEqual({
      id: "p1",
      thing: {
        type: "Pitfall",
        title: "Webhooks may be sent twice",
        text: "Answer **first**, work later.",
        fields: { severity: "high" },
      },
    })
    expect(document.querySelector("form")).toBeNull()
  })

  it("says what the server refused, and keeps what I typed", async () => {
    await mount(
      ThingPage,
      base({
        SaveThing: () => Effect.fail(new Refused({ message: literal("The base is read only.") })),
      }),
      PARAMS,
    )
    await press("Edit")
    await type(field("Title"), "Another")
    await press("Save")
    expect(said()).toContain("The base is read only.")
    expect((field("Title") as HTMLInputElement).value).toBe("Another")
  })

  it("is removed once I say so", async () => {
    const { asked, calls } = await mount(
      ThingPage,
      base({ RemoveThing: () => Effect.void }),
      PARAMS,
    )
    await press("Remove this thing")
    expect(calls.some((one) => one.tag === "RemoveThing")).toBe(false)
    const dialog = document.querySelector("[role=alertdialog], [role=dialog]")
    expect(dialog?.textContent).toContain("I can undo it")
    await press("Remove", dialog ?? document)
    expect(asked("RemoveThing")).toEqual({ id: "p1" })
    expect(window.location.hash).toBe("#/p/knowledge")
  })

  it("is linked to a thing the relation allows", async () => {
    const service = rowOf("s2", { type: "Service", title: "Search" })
    const { asked } = await mount(
      ThingPage,
      base({
        ListThings: () => Effect.succeed({ things: [service], meaning: true, total: 1 }),
        SaveRelation: () => Effect.succeed(pageOf().around.relations[0]),
        "core.ListParsedTargets": () => Effect.succeed([]),
      }),
      PARAMS,
    )
    await press("Link")
    await choose("Relation", "AFFECTS")
    await choose("To what", "Search")
    await press("Link", document.querySelector("[role=dialog]") ?? document)
    expect(asked("ListThings")).toMatchObject({ type: "Service" })
    expect(asked("SaveRelation")).toEqual({
      name: "AFFECTS",
      from: { _tag: "Thing", id: "p1" },
      to: { _tag: "Thing", id: "s2" },
    })
  })

  /** `SHOWS_IN` goes from a pitfall to a service or an issue. */
  const SHOWS_IN: Ontology = {
    ...ONTOLOGY,
    types: [...ONTOLOGY.types, { name: "Decision", description: "What we chose." }],
    relations: [
      {
        name: "SHOWS_IN",
        description: "Where it shows.",
        from: ["Pitfall"],
        to: ["Service", "Issue"],
      },
    ],
  }
  const on = (document: Ontology) => () =>
    live(homeOf({ ontology: { document, issues: [], digest: "o1", file: "/p/o.json" } }))

  it("asks for each type a relation may go to, so that none hides another", async () => {
    const { calls } = await mount(
      ThingPage,
      base({
        WatchHome: on(SHOWS_IN),
        ListThings: ({ type: of }) => {
          const things =
            of === "Service"
              ? [rowOf("s2", { type: "Service", title: "Search" })]
              : of === "Issue"
                ? []
                : Array.from({ length: 50 }, (_, i) => rowOf(`x${i}`))
          return Effect.succeed({ things, meaning: true, total: things.length })
        },
        "core.ListParsedTargets": () => Effect.succeed([]),
      }),
      PARAMS,
    )
    await press("Link")
    await choose("Relation", "SHOWS_IN")
    await choose("To what", "Search")
    const types = calls.flatMap(({ tag, payload }) =>
      tag === "ListThings" ? [(payload as { readonly type: string | null }).type] : [],
    )
    expect([...new Set(types)]).toEqual(["Service", "Issue"])
  })

  it("does not offer the thing I am on as its own other end", async () => {
    const ref = { kind: "linear.issue", id: "ENG-7" }
    await mount(
      ThingPage,
      base(
        {
          ListThings: () => Effect.succeed({ things: [], meaning: true, total: 0 }),
          "core.ListParsedTargets": () =>
            Effect.succeed([
              { ref, label: "ENG-7", title: "Itself" },
              { ref: { ...ref, id: "ENG-8" }, label: "ENG-8", title: "Another" },
            ]),
        },
        pageOf({
          id: "linear.issue:ENG-7",
          type: "Issue",
          target: { ...ref, url: null, state: null, tags: [] },
        }),
      ),
      { params: { id: "linear.issue:ENG-7" } },
    )
    await press("Link")
    await choose("Relation", "CONTRADICTS")
    await type(field("To what"), "ENG")
    await waitForList()
    expect(options().some((one) => one.includes("Another"))).toBe(true)
    expect(options().some((one) => one.includes("Itself"))).toBe(false)
  })

  it("can be put in another type once its own comes from my tools", async () => {
    const types = ONTOLOGY.types.map((one) =>
      one.name === "Pitfall" ? { name: "Pitfall", description: "x", from: ["github.issue"] } : one,
    )
    const { asked, calls } = await mount(
      ThingPage,
      base({ WatchHome: on({ ...ONTOLOGY, types }), SaveThing: () => Effect.succeed("p1") }),
      PARAMS,
    )
    await press("Edit")
    // Its field is one of the type it had, and not one the ontology would have lost.
    expect(said()).toContain("This type has no field severity: gone once I save.")
    await type(field("Title"), "Sent twice")
    await press("Save")
    expect(said()).toContain("Pitfall comes from my tools")
    expect(calls.some((one) => one.tag === "SaveThing")).toBe(false)
    await choose("Type", "Service")
    await press("Save")
    expect(asked("SaveThing")).toMatchObject({ id: "p1", thing: { type: "Service", fields: {} } })
  })

  it("draws what is around it, and says the same in words", async () => {
    const { asked } = await mount(ThingPage, base(), PARAMS)
    expect(asked("ListAround")).toEqual({ id: "p1", steps: 1 })
    await press("2 steps")
    expect(asked("ListAround")).toEqual({ id: "p1", steps: 2 })
    await press("The same in words")
    const words = document.querySelector('ul[aria-label="The same in words"]')
    expect(words?.textContent).toContain("Webhooks are sent twice AFFECTS Billing")
  })

  it("is read only when it comes from my tools", async () => {
    await mount(
      ThingPage,
      base(
        {},
        pageOf({
          type: "Issue",
          label: "ENG-7",
          fields: {},
          target: { kind: "linear.issue", id: "ENG-7", url: null, state: "Done", tags: [] },
        }),
      ),
      PARAMS,
    )
    expect(said()).toContain("Done")
    expect(() => named("button", "Edit")).toThrow()
  })

  it("says that it is not there", async () => {
    await mount(ThingPage, base({}, null), PARAMS)
    expect(said()).toContain("This thing is not in the base")
  })
})

describe("a new thing", () => {
  const hash = "#/p/knowledge/new?type=Pitfall"

  it("asks for what the ontology asks for before it is sent", async () => {
    const { asked, calls } = await mount(
      NewThingPage,
      base({ SaveThing: () => Effect.succeed("p9") }),
      { hash },
    )
    await type(field("Text"), "It retries.")
    await press("Create")
    expect(calls.some((one) => one.tag === "SaveThing")).toBe(false)
    expect(said()).toContain("It needs a title.")
    await type(field("Title"), "Sent twice")
    await type(field("Severity"), "high")
    await press("Create")
    expect(asked("SaveThing")).toEqual({
      id: null,
      thing: {
        type: "Pitfall",
        title: "Sent twice",
        text: "It retries.",
        fields: { severity: "high" },
      },
    })
    expect(window.location.hash).toBe("#/p/knowledge/t/p9")
  })

  it("says no for a switch I left alone", async () => {
    const [issue, pitfall, ...rest] = ONTOLOGY.types
    const flag = {
      name: "known",
      type: "boolean" as const,
      label: literal("Known"),
      description: "Whether customers know.",
    }
    const types = [
      ...(issue === undefined ? [] : [issue]),
      ...(pitfall === undefined ? [] : [{ ...pitfall, fields: [flag] }]),
      ...rest,
    ]
    const { asked } = await mount(
      NewThingPage,
      base({
        WatchHome: () =>
          live(
            homeOf({
              ontology: {
                document: { ...ONTOLOGY, types },
                issues: [],
                digest: "o1",
                file: "/p/o.json",
              },
            }),
          ),
        SaveThing: () => Effect.succeed("p9"),
      }),
      { hash },
    )
    await type(field("Title"), "Sent twice")
    await press("Create")
    expect(asked("SaveThing")).toMatchObject({ thing: { fields: { known: false } } })
  })
})
