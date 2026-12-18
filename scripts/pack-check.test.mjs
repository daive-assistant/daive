import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  authoredProblems,
  catalogProblems,
  copyProblems,
  filesOfPage,
  isWebChunkOf,
  launchProblems,
  overridesOf,
  problemsOf,
  rangeProblems,
  storeProblems,
} from "./pack-check.mjs"

const held = (owner, ...kinds) => ({
  owner,
  kinds: kinds.map((kind) => ({ kind, rows: 0 })),
  bytes: 0,
})

describe("overridesOf", () => {
  const at = (version, dependencies = {}) => ({ version, dependencies })

  it("pins a package that has one version by its name, whoever needs it", () => {
    expect(
      overridesOf([
        { dependencies: { ws: at("8.1.0", { ms: at("2.1.3") }) } },
        { devDependencies: { ms: at("2.1.3") } },
      ]),
    ).toEqual(
      new Map([
        ["ws", "8.1.0"],
        ["ms", "2.1.3"],
      ]),
    )
  })

  it("pins one that has several for each package that needs it", () => {
    expect(
      overridesOf([
        {
          dependencies: {
            ws: at("8.1.0", { ms: at("2.1.3") }),
            "@a/b": { ...at("1.0.0"), optionalDependencies: { ms: at("1.0.0") } },
          },
        },
      ]),
    ).toEqual(
      new Map([
        ["ws", "8.1.0"],
        ["@a/b", "1.0.0"],
        ["ws@8.1.0>ms", "2.1.3"],
        ["@a/b@1.0.0>ms", "1.0.0"],
      ]),
    )
  })

  it("leaves the packages of the workspace to their archives, and follows what they need", () => {
    expect(
      overridesOf([{ dependencies: { "@daive/sdk": at("link:../sdk", { ms: at("2.1.3") }) } }]),
    ).toEqual(new Map([["ms", "2.1.3"]]))
  })
})

describe("problemsOf", () => {
  it("says each file of a node_modules the archive holds, at any depth", () => {
    const root = mkdtempSync(join(tmpdir(), "pack-check-archive-"))
    try {
      mkdirSync(join(root, "dist", "shared", "node_modules", ".vite"), { recursive: true })
      writeFileSync(join(root, "package.json"), '{ "name": "@a/b", "version": "1.0.0" }')
      writeFileSync(join(root, "dist", "shared", "index.js"), "")
      expect(problemsOf("packages/b", root).problems).toEqual([])

      writeFileSync(join(root, "dist", "shared", "node_modules", ".vite", "x.json"), "{}")
      expect(problemsOf("packages/b", root).problems).toEqual([
        "dist/shared/node_modules/.vite/x.json is in a node_modules, which is not the package's",
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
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

describe("filesOfPage", () => {
  const block = (file, text) => `\`\`\`ts title="${file}"\n${text}\`\`\`\n`

  it("gives the code blocks that have a title, by that title", () => {
    const page = `# A page\n\n${block("a.ts", "const a = 1\n")}\n\`\`\`sh\npnpm test\n\`\`\`\n\n${block("src/b.ts", "\nconst b = 2\n")}`
    expect([...filesOfPage(page)]).toEqual([
      ["a.ts", "const a = 1\n"],
      ["src/b.ts", "\nconst b = 2\n"],
    ])
  })

  it("refuses a page that writes one file twice", () => {
    expect(() => filesOfPage(block("a.ts", "1\n") + block("a.ts", "2\n"))).toThrow(
      "the page writes a.ts twice",
    )
  })
})

describe("rangeProblems", () => {
  it("finds nothing when those that ask for a module ask for the same", () => {
    const packages = [
      { name: "a", needs: { effect: "4.2.0" } },
      { name: "b", needs: { effect: "4.2.0", react: "^19.3.1" } },
    ]
    expect(rangeProblems(["effect", "react"], packages)).toEqual([])
  })

  it("says who asks for another version", () => {
    const packages = [
      { name: "a", needs: { effect: "4.2.0" } },
      { name: "b", needs: { effect: "4.1.0" } },
    ]
    expect(rangeProblems(["effect"], packages)).toEqual([
      "effect is not asked for at one version: 4.2.0 by a, 4.1.0 by b",
    ])
  })
})

describe("copyProblems", () => {
  it("leaves out a holder that needs no copy of the module", () => {
    const holders = [
      { holder: "the project", copies: { effect: "/p/effect" } },
      { holder: "the core", copies: { effect: "/p/effect", "react-dom": "/p/react-dom" } },
    ]
    expect(copyProblems(["effect", "react-dom"], holders)).toEqual([])
  })

  it("finds nothing when every holder has the first one's copies", () => {
    const copies = { effect: "/p/effect", react: "/p/react" }
    expect(
      copyProblems(
        ["effect", "react"],
        [
          { holder: "the project", copies },
          { holder: "the core", copies },
        ],
      ),
    ).toEqual([])
  })

  it("names the module, who holds another copy of it, and who finds none", () => {
    expect(
      copyProblems(
        ["effect", "react"],
        [
          { holder: "the project", copies: { effect: "/p/effect", react: undefined } },
          { holder: "the core", copies: { effect: "/q/effect", react: "/q/react" } },
        ],
      ),
    ).toEqual([
      "effect is there twice: the project holds /p/effect and the core holds /q/effect",
      "the project finds no react",
    ])
  })
})
