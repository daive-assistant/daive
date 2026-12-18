import { PermissionRequest } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  closeRefusal,
  IDLE_MS,
  idlest,
  idleTooLong,
  processWorks,
  reapable,
  restingStatus,
  statusAfterRestart,
  takesPlace,
} from "../../../../src/server/sessions/domain/activity.ts"

const request = (parkedAt?: number) =>
  new PermissionRequest({
    id: "r",
    tool: "Bash",
    input: {},
    title: null,
    reason: null,
    preview: null,
    ...(parkedAt === undefined ? {} : { parkedAt }),
  })

describe("the activity of a session", () => {
  it("waits once a turn ended while a request is parked", () => {
    expect(restingStatus([request(1)], "idle")).toBe("waiting")
    expect(restingStatus([], "idle")).toBe("idle")
    expect(restingStatus([request(1)], "failed")).toBe("failed")
  })

  it("after a restart, a cut turn is interrupted, unless what it waited on parked", () => {
    expect(statusAfterRestart("running", [])).toBe("interrupted")
    expect(statusAfterRestart("waiting", [request(1)])).toBe("waiting")
    expect(statusAfterRestart("running", [request(1)])).toBe("waiting")
    expect(statusAfterRestart("idle", [])).toBe("idle")
    expect(statusAfterRestart("failed", [])).toBe("failed")
  })

  it("after a restart, a turn paused for the usage limit still works, and waits on what parked", () => {
    expect(statusAfterRestart("running", [], true)).toBe("running")
    expect(statusAfterRestart("running", [request(1)], true)).toBe("waiting")
    expect(statusAfterRestart("idle", [], true)).toBe("idle")
  })

  it("cannot be closed while it works, or waits in a live turn", () => {
    expect(closeRefusal({ status: "running", pending: [] })).toBe("working")
    expect(closeRefusal({ status: "waiting", pending: [request()] })).toBe("working")
    expect(closeRefusal({ status: "waiting", pending: [request(1)] })).toBeNull()
    expect(closeRefusal({ status: "idle", pending: [] })).toBeNull()
    // Its turn over, tasks still run in its background: closing would end them.
    expect(closeRefusal({ status: "idle", pending: [], background: 1 })).toBe("working")
    expect(closeRefusal({ status: "idle", pending: [], background: 0 })).toBeNull()
  })
})

describe("the pool of processes", () => {
  it("closes the one idle the longest, never one that works", () => {
    const open = [
      { id: "a", working: false, idleSince: 30 },
      { id: "b", working: true, idleSince: 10 },
      { id: "c", working: false, idleSince: 20 },
    ]
    expect(idlest(open)?.id).toBe("c")
    expect(idlest([{ id: "b", working: true, idleSince: 0 }])).toBeNull()
    expect(idleTooLong(0, IDLE_MS)).toBe(false)
    expect(idleTooLong(0, IDLE_MS + 1)).toBe(true)
  })

  it("never closes one that runs tasks in the background, its turn over", () => {
    expect(processWorks({ turn: false, background: 0 })).toBe(false)
    expect(processWorks({ turn: true, background: 0 })).toBe(true)
    expect(processWorks({ turn: false, background: 2 })).toBe(true)
    expect(reapable({ turn: false, background: 1, idleSince: 0 }, IDLE_MS + 1)).toBe(false)
    expect(reapable({ turn: true, background: 0, idleSince: 0 }, IDLE_MS + 1)).toBe(false)
    expect(reapable({ turn: false, background: 0, idleSince: 0 }, IDLE_MS + 1)).toBe(true)
    expect(reapable({ turn: false, background: 0, idleSince: 0 }, IDLE_MS)).toBe(false)
  })

  it("counts a place for what works, never a turn paused for the usage limit", () => {
    const at = { turn: false, paused: false, resuming: false, background: 0 }
    expect(takesPlace(at)).toBe(false)
    expect(takesPlace({ ...at, turn: true })).toBe(true)
    expect(takesPlace({ ...at, turn: true, paused: true })).toBe(false)
    expect(takesPlace({ ...at, turn: true, paused: true, resuming: true })).toBe(true)
    expect(takesPlace({ ...at, turn: true, paused: true, background: 1 })).toBe(true)
    expect(takesPlace({ ...at, background: 2 })).toBe(true)
  })
})
