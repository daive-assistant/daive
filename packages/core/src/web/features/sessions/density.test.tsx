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
import { type Density, type DensityPlace, rowHolding } from "./model/densityModel.ts"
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
    await keepsTheRowRead(
      Array.from({ length: 8 }, (_, index) => turn(index + 1, 6)).flat(),
      "Step 5.3",
    )
  })

  it("keeps it in a turn of 2 000 entries, under its « Show N earlier steps »", async () => {
    // One turn past the rows drawn at once (`ROWS_SHOWN`): its start is hidden above a row.
    const events = turn(1, 222)
    assert.isAtLeast(events.length, 2_000)
    await keepsTheRowRead(events, "Step 1.200", true)
  })
})

const spanOf = (row: HTMLElement) => ({
  first: Number(row.dataset.first),
  last: row.dataset.last === "" || row.dataset.last === undefined ? null : Number(row.dataset.last),
})

/**
 * Mounts the page on `events` in Normal, scrolls to the row that says `read`, 7 px above the
 * view's top, then goes to Summary and to Everything: each time, the row that holds what I read
 * stands where it stood, to 2 px. `underEarlier`: that row is drawn under « Show N earlier steps ».
 */
const keepsTheRowRead = async (
  events: ReadonlyArray<SessionEvent>,
  read: string,
  underEarlier = false,
) => {
  const fake = makeFakeDaive()
  await fake.setSessions([session])
  await fake.addEntries("s1", numbered(events))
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
    const row = rows().find((one) => one.textContent?.includes(read) === true)
    if (row === undefined) throw new Error("no row to read")
    const turnKey = row.closest<HTMLElement>("[data-turn]")?.dataset.turn
    const inTurn = (one: Element) =>
      one.closest<HTMLElement>("[data-turn]")?.dataset.turn === turnKey
    if (underEarlier) {
      const earlier = rows().findIndex(
        (one) => inTurn(one) && /Show [\d,]+ earlier steps/.test(one.textContent ?? ""),
      )
      assert.isAtLeast(earlier, 0)
      assert.isBelow(earlier, rows().indexOf(row))
    }
    const offset = -7
    await act(async () => {
      box.dispatchEvent(new Event("wheel"))
      box.scrollTop = rows().indexOf(row) * ROW - offset
      box.dispatchEvent(new Event("scroll"))
    })
    await settle()
    assert.strictEqual(row.getBoundingClientRect().top, offset)

    await press(mounted, "summary")
    // Folded, it is under the steps of its turn: they stand where it stood.
    const folded = rows().find(
      (one) => inTurn(one) && /^[\d,]+ steps/.test(one.textContent?.trim() ?? ""),
    )
    if (folded === undefined) throw new Error("no steps")
    assert.isBelow(Math.abs(folded.getBoundingClientRect().top - offset), 2)
    const steps = spanOf(folded).first

    await press(mounted, "everything")
    // The row that holds what I read (its turn's steps start there) is back where it stood.
    const mine = rows().filter(inTurn)
    const again = mine[rowHolding(mine.map(spanOf), steps)]
    if (again === undefined) throw new Error("no row")
    assert.isBelow(Math.abs(again.getBoundingClientRect().top - offset), 2)
  } finally {
    Element.prototype.getBoundingClientRect = original
  }
}
