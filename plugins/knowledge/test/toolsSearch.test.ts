import { literal } from "@daive/sdk/contracts"
import { DaiveClient, type PaletteItem, type PaletteProvider } from "@daive/sdk/web"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer, Stream } from "effect"
import { Atom, AtomRegistry } from "effect/reactivity"
import { findTargets } from "../src/web/data/targets.ts"

const ISSUE: PaletteItem = {
  key: "7",
  title: literal("Paginate exports"),
  target: { kind: "linear.issue", id: "7" },
}

/** The core, which finds no reference in what is typed. */
const core = Layer.succeed(
  DaiveClient,
  DaiveClient.of(((): unknown => Effect.succeed([])) as unknown as DaiveClient["Service"]),
)

describe("the search in my tools", () => {
  it("takes the first answer of a plugin that follows its rows, without waiting for its end", async () => {
    const following: PaletteProvider = {
      id: "linear.issues",
      group: literal("Issues"),
      icon: () => null,
      search: Atom.family(() => Atom.make(Stream.concat(Stream.make([ISSUE]), Stream.never))),
    }
    const found = await findTargets(
      AtomRegistry.make({ initialValues: [Atom.initialValue(DaiveClient.runtime.layer, core)] }),
      [following],
      "pagin",
      new Set(["linear.issue"]),
      () => "Paginate exports",
      AbortSignal.timeout(2_000),
    )
    expect(found.map(({ title }) => title)).toEqual(["Paginate exports"])
  })
})
