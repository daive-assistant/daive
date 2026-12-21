// @vitest-environment happy-dom
import { Circle, Repeat } from "lucide-react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "../internal/testRender.tsx"
import { FlowCanvas, type FlowCanvasProps, linesOf } from "./FlowCanvas.tsx"
import { positionsOf } from "./layout.ts"
import type { FlowEdge, FlowNode } from "./model.ts"

afterEach(cleanup)

const node = (id: string, x: number, more: Partial<FlowNode> = {}): FlowNode => ({
  id,
  icon: Circle,
  tint: "zinc",
  label: id.toUpperCase(),
  exits: [{ id: "next" }],
  hasInput: true,
  position: { x, y: 0 },
  ...more,
})

const nodes = [
  node("a", 0),
  node("b", 400, { mark: { label: "Kept", tone: "success" } }),
  node("c", 800, { mark: { label: "Will run", tone: "info" } }),
]
const edges: ReadonlyArray<FlowEdge> = [
  { id: "ab", source: "a", exit: "next", target: "b", insert: true },
  { id: "bc", source: "b", exit: "next", target: "c" },
]

const canvas = async (more: Partial<FlowCanvasProps> = {}) => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {})
  const rendered = await render(
    <FlowCanvas
      mode="edit"
      nodes={nodes}
      edges={edges}
      selected={[]}
      onSelect={() => {}}
      {...more}
    />,
  )
  const real = errors.mock.calls.filter((call) => !String(call[0]).includes("act("))
  errors.mockRestore()
  expect(real).toEqual([])
  return rendered.container
}

describe("FlowCanvas", () => {
  it("draws a frame around each block, the outer one under the inner one, its label in words", async () => {
    const container = await canvas({
      frames: [
        { id: "inner", label: "Repeat until green", nodes: ["c"], icon: Repeat, tint: "indigo" },
        { id: "outer", label: "For each finding", nodes: ["b", "c"] },
      ],
    })
    const frames = [...container.querySelectorAll("[data-flow-frame]")]
    expect(frames.map((frame) => frame.getAttribute("data-flow-frame"))).toEqual(["outer", "inner"])
    expect(frames[0]?.textContent).toBe("For each finding")
    expect(frames[1]?.textContent).toBe("Repeat until green")
  })

  it("draws no frame when it has none", async () => {
    const container = await canvas()
    expect(container.querySelector("[data-flow-frame]")).toBeNull()
  })

  it("says a card's mark in words, on the card and in its name", async () => {
    const container = await canvas()
    const card = container.querySelector('.react-flow__node[data-id="b"]')
    expect(card?.textContent).toContain("Kept")
    expect(card?.getAttribute("aria-label")).toBe("B, Kept")
    const plain = container.querySelector('.react-flow__node[data-id="a"]')
    expect(plain?.getAttribute("aria-label")).toBe("A")
  })
})

describe("the lines", () => {
  const positions = positionsOf(nodes, edges)
  const pointed = { selected: null, hovered: null }

  it("put a + in the middle of a line that takes a card, named by its ends", () => {
    const lines = linesOf(nodes, edges, positions, true, {
      ...pointed,
      insert: (from, to) => `Insert between ${from} and ${to}`,
    })
    expect(lines.map((line) => line.data?.insert)).toEqual(["Insert between A and B", undefined])
  })

  it("put none when the page takes no insertion", () => {
    const lines = linesOf(nodes, edges, positions, true, { ...pointed, insert: null })
    expect(lines.every((line) => line.data?.insert === undefined)).toBe(true)
  })

  it("show the line a card would move onto as selected", () => {
    const lines = linesOf(nodes, edges, positions, true, {
      selected: "ab",
      hovered: null,
      insert: null,
    })
    expect(lines.find((line) => line.id === "ab")?.selected).toBe(true)
  })
})
