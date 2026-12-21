import type { RunStepView } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { Atom, AtomRegistry } from "effect/reactivity"
import { makeItemAtoms } from "./items.ts"
import type { RunHeads } from "./runs.ts"

const head = (key: string, state: RunStepView["state"], tick: number): RunStepView => ({
  key,
  id: key,
  parent: "threads",
  title: { literal: "Draft an answer" },
  detail: state === "working" ? { literal: `Turn ${tick}` } : null,
  state,
  run: `run-${key}`,
  startedAt: tick,
  endedAt: state === "done" ? tick : null,
  error: null,
  print: "",
  keptFrom: null,
  costUsd: null,
  took: null,
  seen: null,
  progress: null,
})

/**
 * The render budget of the items list (« Budgets de rendu »): 200 items, a change every 250 ms,
 * no finished line drawn again. The list draws one row per row atom (`ItemRowView`, `memo` with
 * props that stay the same), so a row is drawn again exactly when its atom tells its readers it
 * changed: what this bench counts, on the registry the app reads them with.
 */
describe("the items of an each, followed live", () => {
  it("with 200 items and a change every 250 ms, draws no finished line again", () => {
    const total = 200
    const atOnce = 4
    const heads = Atom.make<RunHeads | null>(null)
    const atoms = makeItemAtoms(heads, "threads", total)
    const registry = AtomRegistry.make()
    const drawn = Array.from({ length: total }, () => 0)
    const unsubscribe = Array.from({ length: total }, (_, index) =>
      registry.subscribe(atoms.row(index), () => {
        drawn[index] = (drawn[index] ?? 0) + 1
      }),
    )
    unsubscribe.push(registry.subscribe(atoms.order("first"), () => {}))
    unsubscribe.push(registry.subscribe(atoms.counts, () => {}))
    unsubscribe.push(registry.subscribe(atoms.states, () => {}))

    // The engine: `atOnce` items in flight; at each tick (250 ms) every one says something new,
    // and the oldest ends while the next begins. Each change is a new map, as `keyedAfter` makes
    // it: the heads that did not change are the very objects they were.
    const held = new Map<string, RunStepView>()
    const publish = () => registry.set(heads, new Map(held))
    let started = 0
    const working: Array<number> = []
    const start = (tick: number) => {
      const index = started++
      working.push(index)
      held.set(`threads[${index}].draft`, head(`threads[${index}].draft`, "working", tick))
    }
    for (let i = 0; i < atOnce; i++) start(0)
    publish()

    /** How many times each finished item was drawn when it finished. */
    const atEnd = new Map<number, number>()
    let tick = 0
    while (working.length > 0) {
      tick += 1
      for (const index of working) {
        held.set(`threads[${index}].draft`, head(`threads[${index}].draft`, "working", tick))
      }
      const ended = working.shift()
      if (ended !== undefined) {
        held.set(`threads[${ended}].draft`, head(`threads[${ended}].draft`, "done", tick))
      }
      if (started < total) start(tick)
      publish()
      if (ended !== undefined) atEnd.set(ended, drawn[ended] ?? 0)
    }
    // A finish at each tick, after the first ones: the run took its 200 items through.
    expect(tick).toBeGreaterThanOrEqual(total)
    expect(registry.get(atoms.counts)).toEqual({
      needsMe: 0,
      failed: 0,
      working: 0,
      done: total,
      total,
    })
    // Every item was drawn as it began, as it moved and as it ended…
    for (let index = 0; index < total; index++) expect(drawn[index]).toBeGreaterThan(1)
    // …and never again once it was done, whatever the others did.
    for (const [index, count] of atEnd) expect(drawn[index]).toBe(count)
    for (const stop of unsubscribe) stop()
  })

  it("keeps the order while only what is shown first moves", () => {
    const heads = Atom.make<RunHeads | null>(null)
    const atoms = makeItemAtoms(heads, "threads", 3)
    const registry = AtomRegistry.make()
    let orders = 0
    const stop = registry.subscribe(atoms.order("first"), () => (orders += 1))
    registry.set(heads, new Map([["threads[1].draft", head("threads[1].draft", "working", 1)]]))
    expect(registry.get(atoms.order("first"))).toEqual([1])
    const seen = orders
    // The same item says something new: the order does not move, nor is it told again.
    registry.set(heads, new Map([["threads[1].draft", head("threads[1].draft", "working", 2)]]))
    expect(orders).toBe(seen)
    registry.set(
      heads,
      new Map([
        ["threads[1].draft", head("threads[1].draft", "failed", 3)],
        ["threads[2].draft", head("threads[2].draft", "needsMe", 3)],
      ]),
    )
    expect(registry.get(atoms.order("first"))).toEqual([2, 1])
    expect(registry.get(atoms.order("done"))).toEqual([2, 1])
    expect(registry.get(atoms.order("all"))).toEqual([2, 1, 0])
    stop()
  })
})
