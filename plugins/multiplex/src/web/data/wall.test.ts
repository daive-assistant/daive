import { assert, describe, it } from "@effect/vitest"
import type { Tile } from "../model/seats.ts"
import { emptyWall, WALL_KEY } from "../model/wall.ts"
import {
  keepFollow,
  readFollow,
  readWall,
  settleWall,
  type TabStorage,
  type WallStorage,
} from "./wall.ts"

/** One browser's `localStorage`, which counts its writes. */
const sharedStorage = () => {
  const kept = new Map<string, string>()
  let writes = 0
  const storage: WallStorage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => {
      writes += 1
      kept.set(key, value)
    },
  }
  return { storage, writes: () => writes }
}

const working = (id: string, startedAt: number): Tile => ({
  id,
  state: "working",
  startedAt,
  endedAt: null,
  idleSince: null,
})

const NOBODY_OPEN: ReadonlySet<string> = new Set()

describe("two tabs on one wall", () => {
  it("converge at calm in one write", () => {
    const browser = sharedStorage()
    const start = emptyWall(0)
    const tiles = [working("session:a", 1), working("session:b", 2), working("session:c", 3)]
    // Each tab holds the wall it read; both see the same sessions and come to calm.
    const first = settleWall(browser.storage, start, tiles, {
      now: 10,
      still: false,
      open: NOBODY_OPEN,
    })
    const second = settleWall(browser.storage, start, tiles, {
      now: 11,
      still: false,
      open: NOBODY_OPEN,
    })
    assert.strictEqual(browser.writes(), 1)
    assert.deepStrictEqual(second.wall, first.wall)
    assert.deepStrictEqual(readWall(browser.storage, 12), first.wall)
  })

  it("lets the tab I use keep its geometry, and gives it the other's wall at calm", () => {
    const browser = sharedStorage()
    const two = [working("session:a", 1), working("session:b", 2)]
    const mine = settleWall(browser.storage, emptyWall(0), two, {
      now: 1,
      still: false,
      open: NOBODY_OPEN,
    }).wall
    // The other tab swapped the two seats meanwhile.
    browser.storage.setItem(
      WALL_KEY,
      JSON.stringify({ ...mine, seats: ["session:b", "session:a"] }),
    )
    const busy = settleWall(browser.storage, mine, two, { now: 2, still: true, open: NOBODY_OPEN })
    assert.deepStrictEqual(busy.wall.seats, ["session:a", "session:b"])
    const calm = settleWall(browser.storage, busy.wall, two, {
      now: 5,
      still: false,
      open: NOBODY_OPEN,
    })
    assert.deepStrictEqual(calm.wall.seats, ["session:b", "session:a"])
  })
})

describe("following, per tab", () => {
  const tab = (): TabStorage & { readonly kept: Map<string, string> } => {
    const kept = new Map<string, string>()
    return {
      kept,
      getItem: (key) => kept.get(key) ?? null,
      setItem: (key, value) => void kept.set(key, value),
      removeItem: (key) => void kept.delete(key),
    }
  }

  it("keeps `1` while on and nothing once off", () => {
    const storage = tab()
    assert.isFalse(readFollow(storage))
    keepFollow(storage, true)
    assert.deepStrictEqual([...storage.kept], [["daive.multiplex.follow", "1"]])
    assert.isTrue(readFollow(storage))
    keepFollow(storage, false)
    assert.strictEqual(storage.kept.size, 0)
    assert.isFalse(readFollow(storage))
  })

  it("is off where a tab keeps nothing", () => {
    assert.isFalse(readFollow(null))
    keepFollow(null, true)
  })

  it("reads anything but `1` as off", () => {
    const storage = tab()
    storage.setItem("daive.multiplex.follow", "yes")
    assert.isFalse(readFollow(storage))
  })
})
