import { assert, describe, it } from "@effect/vitest"
import { runWorksIn } from "../../../src/server/app/BusyCheckouts.ts"

const at = (
  status:
    | "queued"
    | "preparing"
    | "running"
    | "waiting"
    | "succeeded"
    | "failed"
    | "cancelled"
    | "interrupted",
  path = "/wt/api-1",
) => ({
  status,
  placement: { workspace: "api", checkout: { _tag: "Main" as const }, path },
})

describe("a run that holds a folder", () => {
  it("keeps the folder busy while it is under way", () => {
    for (const status of ["queued", "preparing", "running", "waiting"] as const) {
      assert.isTrue(runWorksIn(at(status), "/wt/api-1"), status)
    }
  })

  it("lets go of it once it ended, or when it waits for a resume", () => {
    for (const status of ["succeeded", "failed", "cancelled", "interrupted"] as const) {
      assert.isFalse(runWorksIn(at(status), "/wt/api-1"), status)
    }
  })

  it("holds only the folder it is placed in", () => {
    assert.isFalse(runWorksIn(at("running", "/wt/api-2"), "/wt/api-1"))
  })
})
