import { assert, describe, it } from "@effect/vitest"
import { movedRoute, newRoute } from "./routes.ts"

const moved = (search: string) => movedRoute(new URLSearchParams(search))

describe("routes", () => {
  it("still opens what an address of the old page named", () => {
    assert.strictEqual(moved("name=weekly-digest"), "/p/schedules/s/weekly-digest")
    assert.strictEqual(moved("name=weekly-digest&edit=1"), "/p/schedules/s/weekly-digest/edit")
    assert.strictEqual(moved("name=weekly-digest&pause=1"), "/p/schedules/s/weekly-digest?pause=1")
    assert.strictEqual(moved("edit=1"), "/p/schedules/new")
    assert.strictEqual(moved("write=1"), "/p/schedules/new")
    assert.strictEqual(moved("write=1&say=every+monday"), "/p/schedules/new?say=every+monday")
  })

  it("leaves the list's own addresses alone", () => {
    assert.isNull(moved(""))
    assert.isNull(moved("view=week"))
  })

  it("keeps a sentence whole in the address", () => {
    const say = "every friday at 17:00, what is left & why?"
    const query = newRoute({ say }).split("?")[1] ?? ""
    assert.strictEqual(new URLSearchParams(query).get("say"), say)
  })
})
