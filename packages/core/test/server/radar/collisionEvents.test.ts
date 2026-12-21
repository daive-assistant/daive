import {
  COLLISION_CLEARED_EVENT,
  COLLISION_STARTED_EVENT,
  type Collision,
  type RadarState,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { collisionEventsOf } from "../../../src/server/radar/domain/collisionEvents.ts"

const collision = (more: Partial<Collision> = {}): Collision => ({
  id: "api:0123456789ab",
  workspace: "api",
  a: { folder: "/work/fix", branch: "fix", sessions: ["fix-2", "fix-1"] },
  b: { folder: "/work/sso", branch: "sso", sessions: ["sso"] },
  base: "3f2c1a7",
  files: [{ path: "src/auth/session.ts", kind: "content", blocks: [], moreBlocks: 0 }],
  moreFiles: 2,
  since: 50,
  checkedAt: 60,
  seen: "seen",
  told: null,
  ...more,
})

const state = (
  collisions: ReadonlyArray<Collision>,
  folders: ReadonlyArray<string> = ["/work/fix", "/work/sso"],
): RadarState => ({
  status: { _tag: "On" },
  folders: folders.map((folder) => ({
    workspace: "api",
    folder,
    branch: null,
    state: "watching",
    skipped: 0,
  })),
  leftOut: [],
  collisions,
})

describe("collisionEventsOf", () => {
  it("tells a collision once, as one event for both sides, with its lead sessions and paths", () => {
    const [started, ...others] = collisionEventsOf([], state([collision()]))
    assert.deepStrictEqual(others, [])
    assert.strictEqual(started?.name, COLLISION_STARTED_EVENT)
    assert.strictEqual(started?.key, "api:0123456789ab@50:started")
    assert.deepStrictEqual(started?.data, {
      collision: "api:0123456789ab",
      workspace: "api",
      a: "fix-2",
      b: "sso",
      files: 3,
      paths: ["src/auth/session.ts"],
    })
  })

  it("tells nothing while the collision only changes (checked again, told, other blocks)", () => {
    const before = [collision()]
    const later = collision({ checkedAt: 90, seen: "other", told: { at: 80, keeps: "a" } })
    assert.deepStrictEqual(collisionEventsOf(before, state([later])), [])
  })

  it("tells what is shown at the first state, for the key to keep a restart from telling it twice", () => {
    assert.deepStrictEqual(
      collisionEventsOf(null, state([collision()])).map((one) => one.key),
      ["api:0123456789ab@50:started"],
    )
  })

  it("clears it as resolved when its folders are still watched, gone when one is not", () => {
    const [resolved] = collisionEventsOf([collision()], state([]))
    assert.strictEqual(resolved?.name, COLLISION_CLEARED_EVENT)
    assert.strictEqual(resolved?.key, "api:0123456789ab@50:cleared")
    assert.strictEqual(resolved?.data.reason, "resolved")
    const [gone] = collisionEventsOf([collision()], state([], ["/work/fix"]))
    assert.strictEqual(gone?.data.reason, "gone")
  })

  it("ends one occurrence and starts the next when it comes back with another since", () => {
    const events = collisionEventsOf([collision()], state([collision({ since: 90 })]))
    assert.deepStrictEqual(
      events.map((one) => one.key),
      ["api:0123456789ab@50:cleared", "api:0123456789ab@90:started"],
    )
  })

  it("names at most 20 paths, each on one line", () => {
    const files = Array.from({ length: 25 }, (_, index) => ({
      path: `src/${index}\nfile.ts`,
      kind: "content" as const,
      blocks: [],
      moreBlocks: 0,
    }))
    const [started] = collisionEventsOf([], state([collision({ files, moreFiles: 0 })]))
    const paths = started?.data.paths as ReadonlyArray<string>
    assert.strictEqual(paths.length, 20)
    assert.strictEqual(started?.data.files, 25)
    assert.strictEqual(paths[3], "src/3 file.ts")
  })
})
