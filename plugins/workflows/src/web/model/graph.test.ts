import type { RunStepView } from "@daive/sdk/contracts"
import {
  FLOW_CARD_WIDTH,
  FLOW_FRAME_HEADER,
  FLOW_FRAME_PADDING,
  FLOW_GAP,
  type FlowNode,
  flowCardHeight,
  flowFrameBoxes,
} from "@daive/sdk/ui"
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { allSteps, type Step, type WorkflowDocument } from "../../shared/document.ts"
import {
  CARD_HEIGHT,
  CARD_WIDTH,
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

/** The route of a line: along its card's row, up or down in its gap, along its target's row. */
const routeOf = (graph: Graph, edge: GraphEdge): ReadonlyArray<Segment> => {
  const at = (id: string) => graph.nodes.find((node) => node.id === id)?.position ?? { x: 0, y: 0 }
  const from = at(edge.source)
  const to = at(edge.target)
  const sx = from.x + CARD_WIDTH
  const sy = from.y + CARD_HEIGHT / 2
  const tx = to.x
  const ty = to.y + CARD_HEIGHT / 2
  return [
    { x1: sx, y1: sy, x2: edge.via, y2: sy },
    { x1: edge.via, y1: sy, x2: edge.via, y2: ty },
    { x1: edge.via, y1: ty, x2: tx, y2: ty },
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
const throughCard = (segment: Segment, box: { x: number; y: number }) => {
  const right = box.x + CARD_WIDTH
  const bottom = box.y + CARD_HEIGHT
  const xs = [Math.min(segment.x1, segment.x2), Math.max(segment.x1, segment.x2)] as const
  const ys = [Math.min(segment.y1, segment.y2), Math.max(segment.y1, segment.y2)] as const
  return xs[0] < right && xs[1] > box.x && ys[0] < bottom && ys[1] > box.y
}

const overlap = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe("graphOf", () => {
  it("lays out with the geometry of the SDK's canvas", () => {
    expect(CARD_WIDTH).toBe(FLOW_CARD_WIDTH)
    expect(CARD_HEIGHT).toBe(flowCardHeight({ exits: [{ id: "next" }] }))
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
      // Every step has its card (a block, its frame), once; every card but the start is reached.
      const ids = graph.nodes.map((node) => node.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const { step } of allSteps(document.steps)) {
        if (step.kind === "if" || step.kind === "parallel") {
          expect(graph.frames.some((frame) => frame.id === step.id)).toBe(true)
        } else if (step.kind === "each" || step.kind === "repeat") {
          expect(graph.frames.some((frame) => frame.id === step.id)).toBe(true)
        } else expect(ids).toContain(step.id)
      }
      const reached = new Set(graph.edges.map((edge) => edge.target))
      for (const node of graph.nodes) if (node.id !== START) expect(reached).toContain(node.id)
      // No two cards on each other; two frames either nested or apart; a card in its frames only.
      for (const [index, a] of graph.nodes.entries()) {
        for (const b of graph.nodes.slice(index + 1)) {
          expect(
            overlap(
              { ...a.position, width: CARD_WIDTH, height: CARD_HEIGHT },
              { ...b.position, width: CARD_WIDTH, height: CARD_HEIGHT },
            ),
          ).toBe(false)
        }
      }
      for (const [index, a] of graph.frames.entries()) {
        for (const b of graph.frames.slice(index + 1)) {
          const nested =
            a.nodes.every((id) => b.nodes.includes(id)) ||
            b.nodes.every((id) => a.nodes.includes(id))
          if (!nested) expect(overlap(a.box, b.box)).toBe(false)
        }
        for (const node of graph.nodes) {
          const inside = overlap(a.box, {
            ...node.position,
            width: CARD_WIDTH,
            height: CARD_HEIGHT,
          })
          expect(inside).toBe(a.nodes.includes(node.id))
        }
      }
      // The frames are where the canvas draws them: around their cards, with the room left.
      const flowNodes: ReadonlyArray<FlowNode> = graph.nodes.map((node) => ({
        id: node.id,
        icon: (() => null) as never,
        tint: "zinc",
        label: node.title,
        exits: [{ id: "next" }],
        hasInput: true,
        position: node.position,
      }))
      const boxes = flowFrameBoxes(
        graph.frames.map((frame) => ({ id: frame.id, label: "", nodes: frame.nodes })),
        flowNodes,
        Object.fromEntries(graph.nodes.map((node) => [node.id, node.position])),
      )
      // A block whose only content is another block has the same cards as it: the canvas cannot
      // tell which is inside the other (`flowFrameBoxes`), nor draw the blocks around them, so
      // only the others are compared.
      const cardsOf = (frame: Graph["frames"][number]) => [...frame.nodes].sort().join(" ")
      const twinned = graph.frames.filter(
        (frame) => graph.frames.filter((other) => cardsOf(other) === cardsOf(frame)).length > 1,
      )
      for (const frame of graph.frames) {
        const around = twinned.some((twin) => twin.nodes.every((id) => frame.nodes.includes(id)))
        if (!around) expect(boxes[frame.id]).toEqual(frame.box)
      }
      // Lines never cross one another, nor go through a card.
      const routes = graph.edges.map((edge) => ({ edge, segments: routeOf(graph, edge) }))
      for (const [index, a] of routes.entries()) {
        for (const b of routes.slice(index + 1)) {
          for (const one of a.segments) {
            for (const other of b.segments) expect(crosses(one, other)).toBe(false)
          }
        }
        for (const node of graph.nodes) {
          if (node.id === a.edge.source || node.id === a.edge.target) continue
          for (const one of a.segments) expect(throughCard(one, node.position)).toBe(false)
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
