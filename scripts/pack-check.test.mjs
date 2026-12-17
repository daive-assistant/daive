import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  authoredProblems,
  catalogProblems,
  isWebChunkOf,
  launchProblems,
  storeProblems,
} from "./pack-check.mjs"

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

describe("launchProblems", () => {
  const key = "script:list-targets"
  const launched = (more) => ({
    subject: { kind: "script", name: "list-targets" },
    status: "succeeded",
    outputs: { kinds: 3 },
    declared: ["kinds", "summary"],
    error: null,
    log: "",
    ...more,
  })

  it("finds nothing when the run succeeded with outputs it declares", () => {
    expect(launchProblems(key, launched({}))).toEqual([])
  })

  it("says a run that did not succeed, with its error and its log", () => {
    expect(
      launchProblems(
        key,
        launched({
          status: "failed",
          error: { literal: "The script threw." },
          log: "Cannot find module daive:core\n",
        }),
      ),
    ).toEqual([
      'script:list-targets ended failed, not succeeded: {"literal":"The script threw."}\nCannot find module daive:core',
    ])
  })

  it("says a run that set no output, or one it does not declare", () => {
    expect(launchProblems(key, launched({ outputs: {} }))).toEqual([
      "script:list-targets set no output",
    ])
    expect(launchProblems(key, launched({ outputs: { kinds: 3, extra: "x" } }))).toEqual([
      "script:list-targets set the output extra, which it does not declare",
    ])
  })

  it("says an action that was not launched", () => {
    expect(launchProblems(key, undefined)).toEqual(["script:list-targets was not launched"])
  })
})

describe("isWebChunkOf", () => {
  it("takes the web side's chunk, whatever its hash holds", () => {
    expect(isWebChunkOf("scripts", "plugin-scripts-CMbn-euG.js")).toBe(true)
    expect(isWebChunkOf("agents", "plugin-agents-B23ifATF.js")).toBe(true)
    expect(isWebChunkOf("agents", "plugin-agents-a_b-c_d-.js")).toBe(true)
  })

  it("does not take its messages, another plugin's chunk, or a stylesheet", () => {
    expect(isWebChunkOf("scripts", "plugin-scripts-messages-oZSseE5C.js")).toBe(false)
    expect(isWebChunkOf("git", "plugin-git-lab-CMJb8kGu.js")).toBe(false)
    expect(isWebChunkOf("gitlab", "plugin-agents-B23ifATF.js")).toBe(false)
    expect(isWebChunkOf("agents", "plugin-agents-B23ifATF.css")).toBe(false)
  })
})
