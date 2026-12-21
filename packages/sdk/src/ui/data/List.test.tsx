// @vitest-environment happy-dom
import { act, useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { Text } from "../internal/i18n.tsx"
import { cleanup, key, render } from "../internal/testRender.tsx"
import { shownToasts } from "../overlay/toastStore.ts"
import { List, type ListProps, type SortableOptions } from "./List.tsx"
import type { MovedTo } from "./sortModel.ts"

afterEach(cleanup)

const QUEUE = ["Review", "Fix the pipeline", "Update the changelog", "Release"]

type Move = (ids: ReadonlyArray<string>, to: MovedTo) => Promise<Text | null>

/** A queue that applies what the server accepts, as a page would once its watch says so. */
const Queue = ({
  onMove,
  selected = [],
  extra = {},
  items: given,
}: {
  readonly onMove: Move
  readonly selected?: ReadonlyArray<string>
  readonly extra?: Partial<SortableOptions<string>>
  readonly items?: ReadonlyArray<string>
}) => {
  const [items, setItems] = useState<ReadonlyArray<string>>(QUEUE)
  return (
    <List
      aria-label="Queue"
      items={given ?? items}
      getKey={(item) => item}
      selection={{ selected: new Set(selected), onChange: () => {} }}
      sortable={{
        nameOf: (item) => item,
        onMove: async (ids, to) => {
          const why = await onMove(ids, to)
          if (why === null) {
            setItems((before) => {
              const rest = before.filter((item) => !ids.includes(item))
              return [...rest.slice(0, to.index), ...ids, ...rest.slice(to.index)]
            })
          }
          return why
        },
        ...extra,
      }}
      renderRow={(item, { sort }) => (
        <div>
          {sort?.handle}
          <span data-title="">{item}</span>
        </div>
      )}
    />
  )
}

const titles = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-title]")].map((element) => element.textContent)
const rowOf = (container: HTMLElement, name: string) =>
  container.querySelector<HTMLElement>(`[data-list-key="${name}"]`)
const handleOf = (container: HTMLElement, name: string) =>
  container.querySelector<HTMLElement>(`[data-sort-handle="${name}"]`)
const said = (container: HTMLElement) =>
  container.querySelector("[data-sort-said]")?.textContent ?? ""

describe("List sortable", () => {
  it("moves a row with Alt and an arrow, and says where it is", async () => {
    const onMove = vi.fn<Move>(async () => null)
    const { container } = await render(
      <Queue
        onMove={onMove}
        extra={{ announce: (id, order) => `starts around ${order.indexOf(id) + 14}:00` }}
      />,
    )
    await key(rowOf(container, "Fix the pipeline"), "ArrowUp", { altKey: true })
    expect(onMove).toHaveBeenCalledWith(["Fix the pipeline"], {
      index: 0,
      before: null,
      after: "Review",
    })
    expect(titles(container)).toEqual([
      "Fix the pipeline",
      "Review",
      "Update the changelog",
      "Release",
    ])
    expect(said(container)).toBe("Position 1 of 4, starts around 14:00.")
  })

  it("moves the whole selection the row is in, in its order", async () => {
    const onMove = vi.fn<Move>(async () => null)
    const { container } = await render(
      <Queue onMove={onMove} selected={["Review", "Update the changelog"]} />,
    )
    await key(rowOf(container, "Update the changelog"), "ArrowDown", { altKey: true })
    expect(onMove).toHaveBeenCalledWith(["Review", "Update the changelog"], {
      index: 2,
      before: "Release",
      after: null,
    })
    expect(titles(container)).toEqual([
      "Fix the pipeline",
      "Release",
      "Review",
      "Update the changelog",
    ])
  })

  it("puts the rows back when the server refuses, and says why", async () => {
    const onMove = vi.fn<Move>(async () => ({ literal: "The queue changed meanwhile." }))
    const { container } = await render(<Queue onMove={onMove} />)
    await key(rowOf(container, "Release"), "ArrowUp", { altKey: true })
    expect(titles(container)).toEqual(QUEUE)
    expect(said(container)).toBe("The queue changed meanwhile.")
    expect(shownToasts().some((toast) => toast.title === "The queue changed meanwhile.")).toBe(true)
  })

  it("lifts with Space on the grip, moves with the arrows, and drops with Space", async () => {
    const onMove = vi.fn<Move>(async () => null)
    const previews: Array<ReadonlyArray<string> | null> = []
    const { container } = await render(
      <Queue onMove={onMove} extra={{ onPreview: (order) => previews.push(order) }} />,
    )
    const handle = handleOf(container, "Fix the pipeline")
    expect(handle?.getAttribute("aria-roledescription")).toBe("sortable")
    await key(handle, " ")
    expect(said(container)).toBe("Lifted Fix the pipeline, position 2 of 4.")
    await key(handleOf(container, "Fix the pipeline"), "ArrowDown")
    await key(handleOf(container, "Fix the pipeline"), "ArrowDown")
    expect(said(container)).toBe("Position 4 of 4.")
    expect(onMove).not.toHaveBeenCalled()
    await key(handleOf(container, "Fix the pipeline"), " ")
    expect(said(container)).toBe("Dropped at position 4 of 4.")
    expect(onMove).toHaveBeenCalledWith(["Fix the pipeline"], {
      index: 3,
      before: "Release",
      after: null,
    })
    expect(titles(container)).toEqual([
      "Review",
      "Update the changelog",
      "Release",
      "Fix the pipeline",
    ])
    expect(previews.at(-1)).toBeNull()
  })

  it("puts a lifted row back with Escape", async () => {
    const onMove = vi.fn<Move>(async () => null)
    const { container } = await render(<Queue onMove={onMove} />)
    await key(handleOf(container, "Review"), " ")
    await key(handleOf(container, "Review"), "ArrowDown")
    await key(handleOf(container, "Review"), "Escape")
    expect(said(container)).toBe("Cancelled. Back at position 1 of 4.")
    expect(titles(container)).toEqual(QUEUE)
    expect(onMove).not.toHaveBeenCalled()
  })

  it("ends the gesture when the lifted row leaves the list", async () => {
    const onMove = vi.fn<Move>(async () => null)
    const { container, rerender } = await render(<Queue onMove={onMove} items={QUEUE} />)
    await key(handleOf(container, "Fix the pipeline"), " ")
    await rerender(
      <Queue onMove={onMove} items={QUEUE.filter((item) => item !== "Fix the pipeline")} />,
    )
    await act(async () => {})
    expect(said(container)).toBe("Fix the pipeline left the list. Nothing moved.")
    expect(onMove).not.toHaveBeenCalled()
  })

  it("moves nothing when it cannot, and shows no grip for a lone row", async () => {
    const onMove = vi.fn<Move>(async () => null)
    const { container } = await render(
      <Queue onMove={onMove} extra={{ disabled: "Not connected: nothing can move now." }} />,
    )
    expect(handleOf(container, "Review")?.getAttribute("aria-disabled")).toBe("true")
    await key(rowOf(container, "Release"), "ArrowUp", { altKey: true })
    await key(handleOf(container, "Review"), " ")
    expect(onMove).not.toHaveBeenCalled()
    await cleanup()
    const alone = await render(<Queue onMove={onMove} items={["Review"]} />)
    expect(handleOf(alone.container, "Review")).toBeNull()
  })
})

const NAMES = ["Review", "Fix the pipeline", "Release"]

/** A list that hands the page its keys, with a selection so that `x` and `Esc` are the list's. */
const Keyed = ({
  onKey,
  onOpen,
  grouped,
  sortable,
  selected = [],
}: {
  readonly onKey: NonNullable<ListProps<string>["onKey"]>
  readonly onOpen?: (item: string) => void
  readonly grouped?: (item: string) => string
  readonly sortable?: SortableOptions<string>
  readonly selected?: ReadonlyArray<string>
}) => (
  <List
    aria-label="Keyed"
    items={NAMES}
    getKey={(item) => item}
    selection={{ selected: new Set(selected), onChange: () => {} }}
    onKey={onKey}
    {...(onOpen !== undefined ? { onOpen } : {})}
    {...(grouped !== undefined ? { grouped } : {})}
    {...(sortable !== undefined ? { sortable } : {})}
    renderRow={(item) => (
      <div>
        <span data-title="">{item}</span>
        <input data-field="" aria-label={`Note ${item}`} />
      </div>
    )}
  />
)

describe("List onKey", () => {
  it("hands a key of the page, with the focused row's item", async () => {
    const onKey = vi.fn(() => false)
    const { container } = await render(<Keyed onKey={onKey} />)
    await key(rowOf(container, "Fix the pipeline"), "s")
    await key(rowOf(container, "Release"), "C", { shiftKey: true })
    expect(onKey).toHaveBeenCalledTimes(2)
    const calls = onKey.mock.calls as unknown as ReadonlyArray<
      readonly [{ readonly key: string; readonly shiftKey: boolean }, string]
    >
    expect(calls.map(([event, item]) => [event.key, event.shiftKey, item])).toEqual([
      ["s", false, "Fix the pipeline"],
      ["C", true, "Release"],
    ])
  })

  it("takes the key when it answers true, and lets it go when it answers false", async () => {
    const { container } = await render(<Keyed onKey={(event) => event.key === "s"} />)
    const row = rowOf(container, "Review")
    const outer = vi.fn()
    document.body.addEventListener("keydown", outer)
    await key(row, "s")
    expect(outer).not.toHaveBeenCalled()
    await key(row, "p")
    expect(outer).toHaveBeenCalledTimes(1)
    document.body.removeEventListener("keydown", outer)
  })

  it("prevents the browser's default on a key it took only", async () => {
    const { container } = await render(<Keyed onKey={(event) => event.key === "s"} />)
    const row = rowOf(container, "Review")
    const press = (name: string) => {
      const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })
      row?.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(press("s")).toBe(true)
    expect(press("p")).toBe(false)
  })

  it("never hands over the list's own keys", async () => {
    const onKey = vi.fn(() => true)
    const onOpen = vi.fn()
    const { container } = await render(
      <Keyed onKey={onKey} onOpen={onOpen} selected={["Review"]} />,
    )
    const row = rowOf(container, "Fix the pipeline")
    for (const name of [
      "j",
      "k",
      "ArrowDown",
      "ArrowUp",
      "Home",
      "End",
      "Enter",
      "a",
      "x",
      "Escape",
    ]) {
      await key(rowOf(container, "Fix the pipeline") ?? row, name)
    }
    await key(rowOf(container, "Fix the pipeline"), "x", { shiftKey: true })
    await key(rowOf(container, "Fix the pipeline"), "X", { shiftKey: true })
    await key(rowOf(container, "Fix the pipeline"), "a", { ctrlKey: true, metaKey: true })
    expect(onOpen).toHaveBeenCalledWith("Fix the pipeline")
    expect(onKey).not.toHaveBeenCalled()
  })

  it("never hands over Alt with an arrow in a sortable list", async () => {
    const onKey = vi.fn(() => true)
    const onMove = vi.fn<Move>(async () => null)
    const { container } = await render(
      <Keyed onKey={onKey} sortable={{ nameOf: (item) => item, onMove }} />,
    )
    await key(rowOf(container, "Fix the pipeline"), "ArrowUp", { altKey: true })
    expect(onMove).toHaveBeenCalledTimes(1)
    expect(onKey).not.toHaveBeenCalled()
  })

  it("leaves keys typed in a field of the row to the field", async () => {
    const onKey = vi.fn(() => true)
    const { container } = await render(<Keyed onKey={onKey} />)
    await key(container.querySelector("[data-field]"), "s")
    expect(onKey).not.toHaveBeenCalled()
  })

  it("works in a grouped list, with the item of the focused row", async () => {
    const onKey = vi.fn(() => true)
    const { container } = await render(
      <Keyed onKey={onKey} grouped={(item) => (item === "Release" ? "Later" : "Now")} />,
    )
    await key(rowOf(container, "Release"), "s")
    expect(onKey).toHaveBeenCalledTimes(1)
    expect((onKey.mock.calls[0] as unknown as ReadonlyArray<unknown>)[1]).toBe("Release")
  })
})
