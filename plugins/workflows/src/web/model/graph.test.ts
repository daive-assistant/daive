import type { RunStepView } from "@daive/sdk/contracts"
import {
  FLOW_CARD_WIDTH,
  FLOW_FRAME_HEADER,
  FLOW_FRAME_PADDING,
  FLOW_GAP,
  flowCardHeight,
} from "@daive/sdk/ui"
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { allSteps, type Step, type WorkflowDocument } from "../../shared/document.ts"
import { locate } from "./edit.ts"
import { insertAtExit } from "./exits.ts"
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  cardHeightOf,
  exitHeightOf,
  FRAME_HEADER,
  FRAME_PADDING,
  GAP,
  type Graph,
  type GraphEdge,
  graphOf,
  itemCountOf,
  layoutOf,
  makeLayoutCache,
  START,
  structureOf,
} from "./graph.ts"

/** A random number from a seed, in `[0, n)`: the same seed draws the same document. */
const drawer = (seed: number) => {
  let state = (Math.abs(seed) % 2147483646) + 1
  return (n: number) => {
    state = (state * 48271) % 2147483647
    return state % n
  }
}

/** A valid workflow drawn from `seed`: every kind of step, blocks inside blocks, empty branches. */
const drawn = (seed: number): WorkflowDocument => {
  const draw = drawer(seed)
  let next = 0
  const steps = (depth: number): ReadonlyArray<Step> =>
    Array.from({ length: draw(depth === 0 ? 5 : 4) + (depth === 0 ? 1 : 0) }, () => step(depth))
  const step = (depth: number): Step => {
    const id = `s${next++}`
    const kind = depth >= 3 ? draw(4) : draw(8)
    switch (kind) {
      case 0:
        return { id, kind: "action", action: "agent:review" }
      case 1:
        return { id, kind: "function", function: "gitlab.post_review" }
      case 2:
        return { id, kind: "ask", question: "Go on?" }
      case 3:
        return { id, kind: "wait", for: "10 minutes" }
      case 4:
        return {
          id,
          kind: "if",
          cases: Array.from({ length: 1 + draw(3) }, () => ({
            when: "s0.ok",
            steps: steps(depth + 1),
          })),
          ...(draw(2) === 0 ? { otherwise: steps(depth + 1) } : {}),
        }
      case 5:
        return {
          id,
          kind: "parallel",
          branches: Array.from({ length: draw(4) }, (_, index) => ({
            label: `Branch ${index}`,
            steps: steps(depth + 1),
          })),
        }
      case 6:
        return { id, kind: "each", of: "{{ s0.findings }}", steps: steps(depth + 1) }
      default:
        return { id, kind: "repeat", until: "s0.ok", upTo: 3, steps: steps(depth + 1) }
    }
  }
  return { version: 1, label: "Drawn", steps: steps(0) }
}

interface Segment {
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
}

/** How far from the cards a line that passes under a block goes down, then up again. */
const DIVE = 12

const cardOf = (graph: Graph, id: string) => {
  const node = graph.nodes.find((one) => one.id === id)
  if (node === undefined) throw new Error(`no card ${id}`)
  return {
    node,
    box: { ...node.position, width: CARD_WIDTH, height: cardHeightOf(node.exits.length) },
  }
}

/** Where a line leaves its card, and where it reaches the next one. */
const endsOf = (graph: Graph, edge: GraphEdge) => {
  const { node, box } = cardOf(graph, edge.source)
  const index = node.exits.findIndex((exit) => exit.id === edge.exit)
  const to = cardOf(graph, edge.target).box
  return {
    index,
    from: { x: box.x + CARD_WIDTH, y: box.y + exitHeightOf(node.exits.length, index) },
    to: { x: to.x, y: to.y + CARD_HEIGHT / 2 },
  }
}

/** The way of a line that follows a step or a block: straight on, or at the height it was given. */
const routeOf = (graph: Graph, edge: GraphEdge): ReadonlyArray<Segment> => {
  const { from, to } = endsOf(graph, edge)
  const route = edge.route ?? from.y
  return [
    { x1: from.x, y1: from.y, x2: from.x + DIVE, y2: from.y },
    { x1: from.x + DIVE, y1: from.y, x2: from.x + DIVE, y2: route },
    { x1: from.x + DIVE, y1: route, x2: to.x - DIVE, y2: route },
    { x1: to.x - DIVE, y1: route, x2: to.x - DIVE, y2: to.y },
    { x1: to.x - DIVE, y1: to.y, x2: to.x, y2: to.y },
  ].filter((one) => one.x1 !== one.x2 || one.y1 !== one.y2)
}

const between = (value: number, a: number, b: number) =>
  value > Math.min(a, b) && value < Math.max(a, b)

/** Whether a horizontal and a vertical segment cross inside both (a shared trunk is no crossing). */
const crosses = (a: Segment, b: Segment): boolean => {
  const horizontal = (s: Segment) => s.y1 === s.y2 && s.x1 !== s.x2
  const vertical = (s: Segment) => s.x1 === s.x2 && s.y1 !== s.y2
  if (horizontal(a) && vertical(b)) return between(b.x1, a.x1, a.x2) && between(a.y1, b.y1, b.y2)
  if (vertical(a) && horizontal(b)) return crosses(b, a)
  return false
}

/** Whether a segment passes through the inside of a card's box. */
const throughCard = (
  segment: Segment,
  box: { x: number; y: number; width: number; height: number },
) => {
  const xs = [Math.min(segment.x1, segment.x2), Math.max(segment.x1, segment.x2)] as const
  const ys = [Math.min(segment.y1, segment.y2), Math.max(segment.y1, segment.y2)] as const
  return xs[0] < box.x + box.width && xs[1] > box.x && ys[0] < box.y + box.height && ys[1] > box.y
}

const overlap = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe("graphOf", () => {
  it("lays out with the geometry of the SDK's canvas", () => {
    expect(CARD_WIDTH).toBe(FLOW_CARD_WIDTH)
    for (const count of [1, 2, 5]) {
      const exits = Array.from({ length: count }, (_, index) => ({ id: String(index) }))
      expect(cardHeightOf(count)).toBe(flowCardHeight({ exits }))
    }
    expect(cardHeightOf(1)).toBe(CARD_HEIGHT)
    expect(GAP).toBe(FLOW_GAP)
    expect(FRAME_PADDING).toBe(FLOW_FRAME_PADDING)
    expect(FRAME_HEADER).toBe(FLOW_FRAME_HEADER)
  })

  it.prop(
    "keeps every step of a valid document, with no crossing",
    [Schema.Int],
    ([seed]) => {
      const document = drawn(seed)
      const graph = graphOf(document, null, {})
      // Every step has its card, once; every card but the start is reached, by one line.
      const ids = graph.nodes.map((node) => node.id)
      expect(ids).toEqual([START, ...allSteps(document.steps).map(({ step }) => step.id)])
      expect(graph.edges.map((edge) => edge.target).sort()).toEqual(
        ids.filter((id) => id !== START).sort(),
      )
      // A line leaves an exit of its card, and says where a step put on it goes: before its target.
      for (const edge of graph.edges) {
        expect(endsOf(graph, edge).index).toBeGreaterThanOrEqual(0)
        const next = insertAtExit(document, edge, { id: "new", kind: "ask", question: "" })
        const at = locate(next, "new")
        expect(at?.slot).toEqual(locate(next, edge.target)?.slot)
        expect((at?.index ?? 0) + 1).toBe(locate(next, edge.target)?.index)
      }
      // No two cards on each other; two frames either nested or apart; a card in its frames only.
      const cards = graph.nodes.map((node) => cardOf(graph, node.id))
      for (const [index, a] of cards.entries()) {
        for (const b of cards.slice(index + 1)) expect(overlap(a.box, b.box)).toBe(false)
      }
      for (const [index, a] of graph.frames.entries()) {
        for (const b of graph.frames.slice(index + 1)) {
          const nested =
            a.nodes.every((id) => b.nodes.includes(id)) ||
            b.nodes.every((id) => a.nodes.includes(id))
          if (!nested) expect(overlap(a.box, b.box)).toBe(false)
        }
        for (const { node, box } of cards) {
          expect(overlap(a.box, box)).toBe(a.nodes.includes(node.id))
        }
      }
      // The parts of a block leave its card in their order, top to bottom: their lines never cross.
      const into = graph.edges.filter((edge) => edge.exit.startsWith("part"))
      for (const { id } of graph.nodes) {
        const ends = into.filter((edge) => edge.source === id).map((edge) => endsOf(graph, edge))
        for (const [index, one] of ends.entries()) {
          const next = ends[index + 1]
          if (next === undefined) continue
          expect(next.index).toBeGreaterThan(one.index)
          expect(next.to.y).toBeGreaterThan(one.to.y)
        }
      }
      // The others never cross one another, nor go through a card, nor through a frame they are
      // not in.
      const routes = graph.edges
        .filter((edge) => !into.includes(edge))
        .map((edge) => ({ edge, segments: routeOf(graph, edge) }))
      for (const [index, a] of routes.entries()) {
        for (const b of routes.slice(index + 1)) {
          for (const one of a.segments) {
            for (const other of b.segments) expect(crosses(one, other)).toBe(false)
          }
        }
        for (const { box } of cards) {
          for (const one of a.segments) expect(throughCard(one, box)).toBe(false)
        }
        for (const frame of graph.frames) {
          if (frame.nodes.includes(a.edge.source)) continue
          for (const one of a.segments) expect(throughCard(one, frame.box)).toBe(false)
        }
      }
    },
    { arbitrary: { runs: 300 } },
  )

  it("dresses the cards with the run's heads, and lays them out the same", () => {
    const document: WorkflowDocument = {
      version: 1,
      label: "Review, then answer each thread",
      steps: [
        { id: "review", kind: "action", action: "agent:review" },
        {
          id: "threads",
          kind: "each",
          of: "{{ review.findings }}",
          atOnce: 4,
          steps: [{ id: "draft", kind: "action", action: "agent:draft" }],
        },
        {
          id: "green",
          kind: "repeat",
          until: "ci.ok",
          upTo: 3,
          steps: [{ id: "ci", kind: "wait", for: "10 minutes" }],
        },
      ],
    }
    const head = (key: string, state: RunStepView["state"], more: Partial<RunStepView> = {}) =>
      [
        key,
        {
          key,
          id: key,
          parent: null,
          title: { literal: key },
          detail: null,
          state,
          run: null,
          startedAt: 0,
          endedAt: null,
          error: null,
          print: "",
          keptFrom: null,
          costUsd: null,
          took: null,
          seen: null,
          progress: null,
          ...more,
        } satisfies RunStepView,
      ] as const
    const heads = new Map([
      head("review", "done", { detail: { literal: "4 findings" } }),
      head("threads", "working", {
        detail: { key: "workflows.run.items", params: { count: 200 } },
        progress: { done: 1, failed: 1, total: 3 },
      }),
      head("threads[0].draft", "done"),
      head("threads[1].draft", "failed"),
      head("threads[2].draft", "needsMe"),
      head("green[0].ci", "done"),
      head("green[1].ci", "working"),
    ])
    const graph = graphOf(document, heads, {})
    const node = (id: string) => graph.nodes.find((one) => one.id === id)
    expect(node("review")?.status).toBe("done")
    expect(node("review")?.detail).toEqual({ literal: "4 findings" })
    // An each's card tells its items, counted: what needs me first.
    expect(node("draft")?.status).toBe("waiting")
    expect(node("draft")?.key).toBeNull()
    // A repeat's card shows its last turn.
    expect(node("ci")?.key).toBe("green[1].ci")
    expect(node("ci")?.status).toBe("running")
    expect(itemCountOf(heads.get("threads"))).toBe(200)
    expect(graph.frames.find((frame) => frame.id === "threads")?.key).toBe("threads")
    expect(graph.edges.find((edge) => edge.source === "review")?.taken).toBe(true)
    // What a run did changes no position.
    expect(graph.nodes.map((one) => one.position)).toEqual(
      layoutOf(document).cards.map((card) => card.position),
    )
  })

  it("is laid out again only when the structure of the document changes", () => {
    const cache = makeLayoutCache()
    const document: WorkflowDocument = {
      version: 1,
      label: "Two",
      steps: [
        { id: "one", kind: "action", action: "agent:review" },
        { id: "two", kind: "ask", question: "Go on?" },
      ],
    }
    const first = cache.layoutOf(document)
    for (let update = 0; update < 100; update++) {
      graphOf(document, new Map(), {}, cache.layoutOf(document))
    }
    // An input or a question that changes is no change of structure.
    const asked: WorkflowDocument = {
      ...document,
      steps: [
        { id: "one", kind: "action", action: "agent:review", inputs: { focus: "tests" } },
        { id: "two", kind: "ask", question: "Really?" },
      ],
    }
    expect(structureOf(asked)).toBe(structureOf(document))
    expect(cache.layoutOf(asked)).toBe(first)
    expect(cache.computed()).toBe(1)
    const longer: WorkflowDocument = {
      ...document,
      steps: [...document.steps, { id: "three", kind: "wait", for: "1 hour" }],
    }
    expect(cache.layoutOf(longer)).not.toBe(first)
    expect(cache.computed()).toBe(2)
  })

  it("marks what a try will do while editing", () => {
    const document: WorkflowDocument = {
      version: 1,
      label: "Fix",
      steps: [
        { id: "review", kind: "action", action: "agent:review" },
        { id: "fix", kind: "action", action: "agent:fix" },
      ],
    }
    const graph = graphOf(document, null, {
      review: { fate: "kept", why: "same" },
      fix: { fate: "runs", why: "actionChanged" },
    })
    expect(graph.nodes.find((one) => one.id === "review")?.mark?.text).toEqual({
      key: "workflows.fate.kept",
    })
    expect(graph.nodes.find((one) => one.id === "fix")?.mark?.tone).toBe("warning")
    expect(graph.nodes.every((one) => one.status === undefined)).toBe(true)
  })
})
