// @vitest-environment happy-dom
import {
  AssistantText,
  ME_GRANT,
  Session,
  SessionEntry,
  type SessionEvent,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { useAtomSet } from "@effect/atom-react"
import { afterEach, assert, beforeEach, describe, it } from "@effect/vitest"
import { act } from "react"
import { SessionTile } from "./components/SessionTile.tsx"
import { densityAtom } from "./data/work.ts"
import type { Density, DensityPlace } from "./model/densityModel.ts"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, type Mounted, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const session = new Session({
  id: "s1",
  title: "Sign the outgoing webhooks",
  cwd: "/work/api",
  status: "idle",
  model: null,
  effort: null,
  permissionMode: "default",
  origin: null,
  run: null,
  workspace: null,
  worktree: null,
  result: null,
  readOutside: false,
  grant: ME_GRANT,
  createdAt: 0,
  updatedAt: 0,
  started: true,
  live: false,
  pending: [],
  queued: [],
  costUsd: 0,
  lastWords: null,
  lastTool: null,
  context: null,
  receipt: null,
})

/** A turn of `steps` steps: a text, four reads, then its answer. */
const turn = (index: number, steps: number): ReadonlyArray<SessionEvent> => [
  new UserMessage({ text: `Question ${index}` }),
  ...Array.from({ length: steps }, (_, step): ReadonlyArray<SessionEvent> => {
    const id = `r${index}-${step}`
    return [
      new AssistantText({ text: `Step ${index}.${step}` }),
      ...[0, 1, 2, 3].flatMap((call) => [
        new ToolUse({ id: `${id}-${call}`, tool: "Read", input: { file_path: `/work/${id}.ts` } }),
        new ToolResult({ id: `${id}-${call}`, isError: false, text: "" }),
      ]),
    ]
  }).flat(),
  new AssistantText({ text: `Answer ${index}` }),
  new TurnFinished({ error: null, costUsd: 0.01, durationMs: 1_000 }),
]

const numbered = (events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: index, event }))

/** Sets the density of `place` from a button, as the switch and `v` do. */
const Setter = ({
  place,
  density,
}: {
  readonly place: DensityPlace
  readonly density: Density
}) => {
  const set = useAtomSet(densityAtom(place))
  return (
    <button type="button" data-testid={`set-${density}`} onClick={() => set(density)}>
      {density}
    </button>
  )
}

const press = async (mounted: Mounted, density: Density) => {
  const button = mounted.container.querySelector<HTMLElement>(`[data-testid="set-${density}"]`)
  await act(async () => button?.click())
  await settle()
}

const text = (mounted: Mounted) => mounted.container.textContent ?? ""

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe("the three densities", () => {
  it("draws the page in Normal and a tile in Summary, and keeps each choice", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session])
    await fake.addEntries("s1", numbered(turn(1, 2)))
    const page = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    assert.include(text(page), "Step 1.0")
    assert.include(text(page), "Answer 1")
    assert.notInclude(text(page), "steps")
    await cleanup()

    const tile = await mountOn(
      fake,
      <>
        <SessionTile session="s1" actions={null} />
        <Setter place="small" density="everything" />
      </>,
    )
    // My message, the last text; the rest folded under its steps.
    assert.include(text(tile), "Question 1")
    assert.include(text(tile), "Answer 1")
    assert.notInclude(text(tile), "Step 1.0")
    assert.include(text(tile), "10 steps")
    await press(tile, "everything")
    assert.include(text(tile), "Step 1.0")
    assert.notInclude(text(tile), "10 steps")
    assert.include(localStorage.getItem("daive.session.density") ?? "", '"small":"everything"')
  })

  it("opens one turn in Normal from its steps, the others staying in Summary", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session])
    await fake.addEntries("s1", numbered([...turn(1, 1), ...turn(2, 1)]))
    const mounted = await mountOn(fake, <SessionTile session="s1" actions={null} />)
    const steps = [...mounted.container.querySelectorAll<HTMLElement>("[data-seqs]")].filter(
      (one) => one.textContent?.includes("steps") === true,
    )
    assert.lengthOf(steps, 2)
    await act(async () => steps[1]?.click())
    await settle()
    assert.include(text(mounted), "Step 2.0")
    assert.notInclude(text(mounted), "Step 1.0")
  })

  it("keeps the row I read where it stood when the density changes", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session])
    await fake.addEntries(
      "s1",
      numbered(Array.from({ length: 8 }, (_, index) => turn(index + 1, 6)).flat()),
    )
    const mounted = await mountOn(
      fake,
      <>
        <SessionPage params={{ id: "s1" }} />
        <Setter place="page" density="summary" />
        <Setter place="page" density="everything" />
      </>,
    )
    const box = mounted.container.querySelector<HTMLElement>("[data-conversation-scroll]")
    if (box === null) throw new Error("no conversation")
    // A layout of rows 20 px high, one under the other, in a view of 300 px.
    const ROW = 20
    const rows = () => [...box.querySelectorAll<HTMLElement>("[data-row]")]
    const topOf = (element: Element): number => {
      if (element === box) return 0
      const all = rows()
      const at = element.matches("[data-row]")
        ? all.indexOf(element as HTMLElement)
        : all.findIndex((row) => element.contains(row))
      return at * ROW - box.scrollTop
    }
    const original = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const top = topOf(this)
      const height = this === box ? 300 : ROW
      return {
        top,
        bottom: top + height,
        left: 0,
        right: 0,
        width: 0,
        height,
        x: 0,
        y: top,
      } as DOMRect
    }
    Object.defineProperty(box, "clientHeight", { configurable: true, get: () => 300 })
    Object.defineProperty(box, "scrollHeight", {
      configurable: true,
      get: () => rows().length * ROW,
    })
    try {
      // I scroll up into a turn, and read the middle of one of its rows.
      const read = rows().find((row) => row.textContent?.includes("Step 5.3") === true)
      if (read === undefined) throw new Error("no row to read")
      const turnKey = read.closest<HTMLElement>("[data-turn]")?.dataset.turn
      const inTurn = (row: Element) =>
        row.closest<HTMLElement>("[data-turn]")?.dataset.turn === turnKey
      const offset = -7
      await act(async () => {
        box.dispatchEvent(new Event("wheel"))
        box.scrollTop = rows().indexOf(read) * ROW - offset
        box.dispatchEvent(new Event("scroll"))
      })
      await settle()
      const before = read.getBoundingClientRect().top
      assert.strictEqual(before, offset)

      await press(mounted, "summary")
      // Folded, it is under the steps of its turn: they stand where it stood.
      const folded = rows().find(
        (row) => inTurn(row) && row.textContent?.includes("steps") === true,
      )
      if (folded === undefined) throw new Error("no steps")
      assert.isBelow(Math.abs(folded.getBoundingClientRect().top - offset), 2)

      await press(mounted, "everything")
      const again = rows().find(
        (row) => inTurn(row) && row.textContent?.includes("Step 5.0") === true,
      )
      if (again === undefined) throw new Error("no row")
      // The row that holds what I read (its turn's steps start there) is back where it stood.
      assert.isBelow(Math.abs(again.getBoundingClientRect().top - offset), 2)
    } finally {
      Element.prototype.getBoundingClientRect = original
    }
  })
})
