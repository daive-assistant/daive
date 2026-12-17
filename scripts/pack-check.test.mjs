import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { authoredProblems, catalogProblems, storeProblems } from "./pack-check.mjs"

const held = (owner, ...kinds) => ({
  owner,
  kinds: kinds.map((kind) => ({ kind, rows: 0 })),
  bytes: 0,
})

describe("storeProblems", () => {
  it("finds nothing when each declared store is held with its kinds, and none other", () => {
    expect(
      storeProblems(
        [{ id: "forge", kinds: ["project", "merge_request"] }],
        [held("forge", "project", "merge_request")],
      ),
    ).toEqual([])
    expect(storeProblems([], [])).toEqual([])
  })

  it("says a declared store that is not held, a kind it lacks, and a store nobody declared", () => {
    expect(
      storeProblems(
        [
          { id: "forge", kinds: ["project", "merge_request"] },
          { id: "tracker", kinds: ["issue"] },
        ],
        [held("forge", "project"), held("other", "row")],
      ),
    ).toEqual([
      "forge's store holds no merge_request",
      "tracker declares a store, which is not held",
      "other holds a store it does not declare",
    ])
  })

  it("says an answer that is not a list", () => {
    expect(storeProblems([], undefined)).toEqual(["the store did not answer with a list"])
  })
})

describe("catalogProblems", () => {
  const expected = { targetKinds: ["forge.merge_request"], actionKinds: ["agent"] }

  it("finds nothing when the catalog names every kind expected, whatever else it names", () => {
    expect(
      catalogProblems(expected, {
        targetKinds: ["workspace", "forge.merge_request"],
        actionKinds: ["session", "agent"],
      }),
    ).toEqual([])
  })

  it("says each kind the catalog does not name, and a catalog that did not answer", () => {
    expect(catalogProblems(expected, { targetKinds: [], actionKinds: ["session"] })).toEqual([
      "the catalog names no target kind forge.merge_request",
      "the catalog names no action kind agent",
    ])
    expect(catalogProblems(expected, null)).toEqual(["the catalog did not answer"])
  })
})

describe("authoredProblems", () => {
  const made = () => {
    const root = mkdtempSync(join(tmpdir(), "pack-check-authored-"))
    const home = join(root, "home")
    const site = join(root, "site")
    mkdirSync(home)
    mkdirSync(site)
    return { root, home, site }
  }

  it("finds nothing when a writer wrote under the home and nothing is in the project", () => {
    const { root, home, site } = made()
    try {
      mkdirSync(join(home, "authored", "agents"), { recursive: true })
      writeFileSync(join(home, "authored", "agents", "review.json"), "{}")
      expect(
        authoredProblems({ home, site, ids: ["agents", "forge"], writers: ["agents"] }),
      ).toEqual([])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("says a writer that wrote nothing under the home, and what was written in the project", () => {
    const { root, home, site } = made()
    try {
      mkdirSync(join(site, "agents"))
      mkdirSync(join(site, "authored"))
      expect(authoredProblems({ home, site, ids: ["agents"], writers: ["agents"] })).toEqual([
        `agents wrote nothing under the sandbox's home (${join(home, "authored", "agents")})`,
        "the sandbox wrote agents/ in the project's folder, not under its home",
        "the sandbox wrote authored/ in the project's folder, not under its home",
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
