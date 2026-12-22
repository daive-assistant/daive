// @vitest-environment happy-dom
import { Circle, Repeat } from "lucide-react"
import { act } from "react"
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

describe("the foot of the canvas", () => {
  it("is beside the zoom buttons, after the palette", async () => {
    const container = await canvas({ foot: <button type="button">Try it</button> })
    const zoom = container.querySelector('[aria-label="Zoom in"]')
    const line = zoom?.parentElement?.parentElement
    expect(line?.textContent).toContain("Try it")
    expect((line as HTMLElement).style.left).toBe("12px")
  })
})

describe("the palette of a narrow canvas", () => {
  const palette = [
    {
      type: "one",
      label: "One",
      description: "",
      group: "Cards",
      icon: Circle,
      tint: "zinc" as const,
    },
  ]
  const wide = (width: number) =>
    vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, width, 600))
  const button = (container: HTMLElement, label: string) =>
    [...container.querySelectorAll("button")].find((one) =>
      `${one.getAttribute("aria-label")} ${one.textContent}`.includes(label),
    )
  const line = (container: HTMLElement) =>
    container.querySelector('[aria-label="Zoom in"]')?.parentElement?.parentElement as HTMLElement

  it("opens over the foot, and leaves once I picked in it", async () => {
    const size = wide(300)
    const added: Array<string> = []
    const container = await canvas({ palette, onAdd: (type) => added.push(type) })
    expect(container.querySelector("aside")).toBeNull()
    await act(async () => button(container, "Add a node")?.click())
    expect(container.querySelector("aside")).not.toBeNull()
    expect(line(container).hidden).toBe(true)
    await act(async () => button(container, "One")?.click())
    expect(added).toEqual(["one"])
    expect(container.querySelector("aside")).toBeNull()
    expect(line(container).hidden).toBe(false)
    size.mockRestore()
  })

  it("stays beside the foot when there is room for both", async () => {
    const size = wide(900)
    const container = await canvas({ palette, onAdd: () => {} })
    await act(async () => button(container, "Add a node")?.click())
    await act(async () => button(container, "One")?.click())
    expect(container.querySelector("aside")).not.toBeNull()
    expect(line(container).hidden).toBe(false)
    expect(Number.parseInt(line(container).style.left, 10)).toBeGreaterThan(200)
    size.mockRestore()
  })
})

describe("a canvas whose page places the cards", () => {
  it("selects the focused card with Enter, and leaves the arrows to the page", async () => {
    const picked: Array<ReadonlyArray<string>> = []
    const container = await canvas({ onSelect: (ids) => picked.push(ids) })
    const card = container.querySelector<HTMLElement>('.react-flow__node[data-id="b"]')
    const press = (key: string) =>
      card?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
    press("ArrowRight")
    expect(picked).toEqual([])
    press("Enter")
    expect(picked).toEqual([["b"]])
  })

  it("tells the state of a card while a try runs", async () => {
    const container = await canvas({ nodes: [node("a", 0, { status: "waiting" }), node("b", 400)] })
    expect(container.querySelector('[data-status="waiting"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-status]")).toHaveLength(1)
  })
})

describe("the lines", () => {
  const positions = positionsOf(nodes, edges)
  const pointed = { selected: null, hovered: null, connects: true }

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
      connects: true,
      insert: null,
    })
    expect(lines.find((line) => line.id === "ab")?.selected).toBe(true)
  })

  it("are the page's when it takes no connection: none is picked nor removed by hand", () => {
    const lines = linesOf(nodes, edges, positions, true, {
      ...pointed,
      connects: false,
      insert: null,
    })
    expect(lines.some((line) => line.selectable || line.deletable || line.focusable)).toBe(false)
  })
})

describe("adding on a line", () => {
  it("opens the menu of what can be added, after the exit the line leaves", async () => {
    const added: Array<unknown> = []
    const container = await canvas({
      palette: [
        { type: "ask", label: "Ask", description: "", group: "All", icon: Circle, tint: "zinc" },
      ],
      onAdd: (type, _position, from) => added.push([type, from]),
    })
    // happy-dom measures nothing: xyflow draws no line, but the canvas takes the exit's "+".
    const plus = container.querySelector<HTMLButtonElement>('button[data-exit="next"]')
    plus?.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const option = container.querySelector<HTMLElement>("[role=option]")
    option?.click()
    expect(added).toEqual([["ask", { source: "c", exit: "next" }]])
  })

  it("opens that menu after the exit the page's shortcut names", async () => {
    const added: Array<unknown> = []
    const drawn = (addFrom: FlowCanvasProps["addFrom"]) => (
      <FlowCanvas
        mode="edit"
        nodes={nodes}
        edges={edges}
        selected={[]}
        onSelect={() => {}}
        palette={[
          { type: "ask", label: "Ask", description: "", group: "All", icon: Circle, tint: "zinc" },
        ]}
        onAdd={(type, _position, from) => added.push([type, from])}
        addFrom={addFrom}
      />
    )
    const { container, rerender } = await render(drawn(null))
    expect(container.querySelector("[role=option]")).toBeNull()
    await rerender(drawn({ from: { source: "b", exit: "next" }, key: 1 }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    container.querySelector<HTMLElement>("[role=option]")?.click()
    expect(added).toEqual([["ask", { source: "b", exit: "next" }]])
  })
})
