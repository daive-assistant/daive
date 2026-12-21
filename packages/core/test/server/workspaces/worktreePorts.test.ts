import { DEFAULT_WORKTREE_RECIPE, type Prepared } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { SESSION_MODEL_TEXTS } from "../../../src/server/sessions/domain/ModelTexts.ts"
import {
  filledValueOf,
  freeSlicesOf,
  portRangeOf,
  toldOf,
  worktreeEnvOf,
} from "../../../src/server/workspaces/domain/worktreePorts.ts"

const PROD = portRangeOf("production")

describe("the ports of the worktrees", () => {
  it("are taken below Daive's own, apart for a sandbox", () => {
    assert.deepStrictEqual(PROD, { first: 4100, last: 4999 })
    assert.deepStrictEqual(portRangeOf("sandbox"), { first: 5100, last: 5199 })
    assert.deepStrictEqual(portRangeOf("test"), { first: 5100, last: 5199 })
  })

  it("start every ten, lowest first, past the slices worktrees hold", () => {
    const free = freeSlicesOf(PROD, 5, [
      { first: 4100, count: 5 },
      { first: 4120, count: 10 },
    ])
    assert.deepStrictEqual(free.slice(0, 2), [
      { first: 4110, count: 5 },
      { first: 4130, count: 5 },
    ])
    assert.strictEqual(free.at(-1)?.first, 4990)
    assert.deepStrictEqual(freeSlicesOf(PROD, 0, []), [])
  })

  it("end within the range, and none is left once all are held", () => {
    const sandbox = portRangeOf("sandbox")
    const held = Array.from({ length: 10 }, (_, k) => ({ first: 5100 + 10 * k, count: 3 }))
    assert.deepStrictEqual(freeSlicesOf(sandbox, 3, held), [])
    assert.strictEqual(freeSlicesOf(sandbox, 10, []).length, 10)
  })
})

describe("the variables of a worktree", () => {
  const ports = { first: 4110, count: 5 }

  it("fill {port}, {port+N} and {name}, or give up on a port it lacks", () => {
    assert.strictEqual(filledValueOf("{port}", { ports, name: "a" }), "4110")
    assert.strictEqual(
      filledValueOf("http://localhost:{port+4}/{name}", { ports, name: "a" }),
      "http://localhost:4114/a",
    )
    assert.isNull(filledValueOf("{port+5}", { ports, name: "a" }))
    assert.isNull(filledValueOf("{port}", { ports: null, name: "a" }))
    assert.strictEqual(filledValueOf("{name}", { ports: null, name: "a" }), "a")
  })

  it("are DAIVE_PORT, DAIVE_PORTS, DAIVE_WORKTREE and the recipe's, never PORT unasked", () => {
    const env = worktreeEnvOf({
      ports,
      name: "add-version",
      recipe: {
        ...DEFAULT_WORKTREE_RECIPE,
        env: [
          { name: "API_URL", value: "http://localhost:{port+1}" },
          { name: "PATH", value: "/tmp" },
          { name: "DAIVE_PORT", value: "1" },
        ],
      },
      allowed: (name) => name !== "PATH" && !name.startsWith("DAIVE_"),
    })
    assert.deepStrictEqual(env, {
      API_URL: "http://localhost:4111",
      DAIVE_WORKTREE: "add-version",
      DAIVE_PORT: "4110",
      DAIVE_PORTS: "4110,4111,4112,4113,4114",
    })
    assert.deepStrictEqual(
      worktreeEnvOf({
        ports: null,
        name: "a",
        recipe: { ...DEFAULT_WORKTREE_RECIPE, env: [{ name: "PORT", value: "{port}" }] },
        allowed: () => true,
      }),
      { DAIVE_WORKTREE: "a" },
    )
  })
})

describe("what Claude is told of its worktree", () => {
  const prepared: Prepared = {
    state: "ready",
    startedAt: 0,
    endedAt: 1,
    copied: [],
    cloned: [],
    skipped: [],
    more: 0,
    heldBack: false,
    staleLockfile: null,
    ports: null,
    setup: null,
    run: null,
  }

  it("is nothing when nothing is true", () => {
    assert.isNull(toldOf(prepared))
  })

  it("is only what is true: its ports, a stale lockfile, a failed setup", () => {
    const told = toldOf({
      ...prepared,
      ports: { first: 4110, count: 5 },
      staleLockfile: "pnpm-lock.yaml",
      setup: {
        command: "pnpm install --offline",
        state: "failed",
        exitCode: 1,
        durationMs: 10,
        why: null,
      },
    })
    assert.isNotNull(told)
    if (told === null) return
    assert.strictEqual(
      SESSION_MODEL_TEXTS.worktree(told),
      [
        "Daive prepared this worktree. Ports 4110 to 4114 are reserved for it: start any server there (the first one is in DAIVE_PORT), never on a default port.",
        "node_modules was cloned from a checkout whose pnpm-lock.yaml differs from this branch's: install before you trust a test.",
        "The setup command `pnpm install --offline` failed with exit code 1. Run it again if the work needs it.",
      ].join("\n"),
    )
    const one = toldOf({ ...prepared, ports: { first: 4110, count: 1 } })
    assert.include(one === null ? "" : SESSION_MODEL_TEXTS.worktree(one), "Port 4110 is reserved")
  })
})
