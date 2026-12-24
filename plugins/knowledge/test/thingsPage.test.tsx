// @vitest-environment happy-dom
import { literal, Refused } from "@daive/sdk/contracts"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { ThingsPage } from "../src/web/pages/ThingsPage.tsx"
import { cleanUp, homeOf, live, mount, named, press, rowOf, said } from "./webPages.tsx"

afterEach(cleanUp)

const WatchHome = () => live(homeOf({ contradictions: 1 }))
const FOUND = { things: [rowOf("p1", { title: "Sent twice" })], meaning: true, total: 1 }

describe("the things", () => {
  it("reads what the address asks for", async () => {
    const { asked } = await mount(
      ThingsPage,
      { WatchHome, ListThings: () => Effect.succeed(FOUND) },
      { hash: "#/p/knowledge/things?q=webhook&type=Pitfall" },
    )
    expect(asked("ListThings")).toEqual({
      words: "webhook",
      type: "Pitfall",
      only: null,
      after: 0,
    })
    expect(named("a", "Sent twice").getAttribute("href")).toContain("/t/p1")
    expect(named("button", "Pitfall").getAttribute("aria-pressed")).toBe("true")
  })

  it("keeps a filter in the address", async () => {
    const { asked } = await mount(
      ThingsPage,
      { WatchHome, ListThings: () => Effect.succeed(FOUND) },
      { hash: "#/p/knowledge/things" },
    )
    await press("Contradictions")
    expect(window.location.hash).toContain("only=contradictions")
    expect(asked("ListThings")).toMatchObject({ only: "contradictions" })
  })

  it("goes on page after page, but gives the best of a search at once", async () => {
    const page = Array.from({ length: 50 }, (_, i) => rowOf(`p${i}`))
    const ListThings = ({ words, after }: { readonly words: string; readonly after: number }) =>
      Effect.succeed(
        words !== ""
          ? { things: page, meaning: true, total: 50 }
          : { things: after === 0 ? page : [rowOf("p50")], meaning: true, total: 51 },
      )
    await mount(
      ThingsPage,
      { WatchHome, ListThings },
      {
        hash: "#/p/knowledge/things",
      },
    )
    await press("Show more")
    expect(document.querySelectorAll('a[href*="/t/p"]').length).toBe(51)
    expect(() => named("button", "Show more")).toThrow()
    await cleanUp()
    await mount(ThingsPage, { WatchHome, ListThings }, { hash: "#/p/knowledge/things?q=web" })
    expect(() => named("button", "Show more")).toThrow()
  })

  it("leaves the contradictions for a search, and the search for them", async () => {
    const { asked } = await mount(
      ThingsPage,
      { WatchHome, ListThings: () => Effect.succeed(FOUND) },
      { hash: "#/p/knowledge/things?q=pay&only=contradictions" },
    )
    const filter = () => named("button", "Contradictions").getAttribute("aria-pressed")
    expect(asked("ListThings")).toMatchObject({ words: "pay", only: null })
    expect(filter()).toBe("false")
    await press("Contradictions")
    expect(asked("ListThings")).toMatchObject({ words: "", only: "contradictions" })
    expect(filter()).toBe("true")
  })

  it("says that it found nothing, and that it went by words only", async () => {
    await mount(
      ThingsPage,
      { WatchHome, ListThings: () => Effect.succeed({ things: [], meaning: false, total: 0 }) },
      { hash: "#/p/knowledge/things?q=nope" },
    )
    expect(said()).toContain("Nothing found")
    expect(said()).toContain("words only")
  })

  it("says why it cannot be read", async () => {
    await mount(
      ThingsPage,
      {
        WatchHome,
        ListThings: () => Effect.fail(new Refused({ message: literal("Neo4j is gone.") })),
      },
      { hash: "#/p/knowledge/things" },
    )
    expect(said()).toContain("Neo4j is gone.")
  })
})
