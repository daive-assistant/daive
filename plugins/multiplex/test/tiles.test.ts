import { afterEach, assert, describe, it } from "@effect/vitest"
import { requestsAtom, tileAtom } from "../src/web/data/tiles.ts"
import { disposeWalls, ids, settle, wallOn } from "./fakeWall.ts"
import { askToRun, sessionOf } from "./sessions.ts"

afterEach(disposeWalls)

describe("what one session's change tells the wall", () => {
  it("changes the tile of that session alone: the eight others are told nothing", async () => {
    const sessions = ids(9).map((id) => sessionOf(id))
    const wall = wallOn(sessions)
    const told = new Map<string, number>()
    for (const session of sessions) {
      const id = `session:${session.id}`
      wall.registry.subscribe(tileAtom(id), () => told.set(id, (told.get(id) ?? 0) + 1))
    }
    await settle()
    for (const session of sessions) {
      assert.strictEqual(wall.registry.get(tileAtom(`session:${session.id}`))?.state, "working")
    }

    told.clear()
    await wall.setSessions(
      sessions.map((session, at) =>
        at === 4 ? sessionOf(session.id, { pending: [askToRun("pnpm test")] }) : session,
      ),
    )
    assert.deepStrictEqual([...told], [["session:s005", 1]])
    assert.strictEqual(wall.registry.get(tileAtom("session:s005"))?.state, "needsMe")
  })
})

describe("what the wall says once per request", () => {
  it("gives a new key to a second request on a tile that still needs me", async () => {
    const wall = wallOn([
      sessionOf("s001", { pending: [askToRun("pnpm test")] }),
      sessionOf("s002"),
    ])
    wall.registry.subscribe(requestsAtom, () => undefined)
    await settle()
    const before = wall.registry.get(requestsAtom)
    assert.deepStrictEqual([...before.keys()], ["session:s001"])

    // The first is answered and a second comes at once: the tile never stopped needing me.
    await wall.setSessions([
      sessionOf("s001", { pending: [askToRun("pnpm build")] }),
      sessionOf("s002"),
    ])
    const after = wall.registry.get(requestsAtom)
    assert.deepStrictEqual([...after.keys()], ["session:s001"])
    assert.notStrictEqual(after.get("session:s001"), before.get("session:s001"))

    // Nothing asked any more: nothing is pending, and the next request will be said.
    await wall.setSessions([sessionOf("s001"), sessionOf("s002")])
    assert.strictEqual(wall.registry.get(requestsAtom).size, 0)
  })
})
