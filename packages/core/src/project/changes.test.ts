import { describe, expect, it } from "vitest"
import {
  type Batch,
  batchOf,
  type Change,
  changeOf,
  isServerSource,
  type LocalPlugin,
} from "./changes.ts"

const ROOT = "/work/project"
const plugins: ReadonlyArray<LocalPlugin> = [
  { id: "gitlab", directory: "/work/plugins/gitlab", server: true },
  { id: "scripts", directory: `${ROOT}/plugins/scripts`, server: true },
  { id: "notes", directory: `${ROOT}/plugins/notes`, server: false },
]
const none: Change = { _tag: "None" }
const reload = (plugin: string, file: string): Change => ({ _tag: "Reload", plugin, file })
const restart = (why: string): Change => ({ _tag: "Restart", why })

describe("isServerSource", () => {
  it("is a source a server runs", () => {
    for (const file of ["daive.config.ts", "todo/src/server/index.ts", "todo/daive-plugin.json"]) {
      expect(isServerSource(file), file).toBe(true)
    }
  })

  it("is not what only the browser loads, a test, what is built or installed, nor the state", () => {
    for (const file of [
      "todo/src/web/index.tsx",
      "todo/src/web/model.ts",
      "todo/src/server/index.test.ts",
      "todo/test/plugin.test.ts",
      "todo/dist/server/index.js",
      "node_modules/effect/index.ts",
      ".daive/settings.json",
      ".daive-sandbox.json",
      ".daive-dev.json",
      "README.md",
    ]) {
      expect(isServerSource(file), file).toBe(false)
    }
  })
})

describe("changeOf", () => {
  const of = (folder: string, file: string, mode: "dev" | "sandbox" = "dev") =>
    changeOf(folder, file, plugins, mode)

  it("ignores what is not a server source", () => {
    expect(of("/work/plugins/gitlab", "src/web/index.tsx")).toEqual(none)
    expect(of("/work/plugins/gitlab", "src/server/a.test.ts")).toEqual(none)
    expect(of("/work/plugins/gitlab", "README.md")).toEqual(none)
    expect(of(ROOT, ".daive-dev.json")).toEqual(none)
  })

  it("restarts for a file outside every plugin: the core, the config, the seeds", () => {
    expect(of(ROOT, "daive.config.ts")).toEqual(restart(`${ROOT}/daive.config.ts changed`))
    expect(of("/work/daive/packages/core", "src/server/main.ts")).toEqual(
      restart("/work/daive/packages/core/src/server/main.ts changed"),
    )
    expect(of(ROOT, "fixtures/seeds/greeted/seed.yaml", "sandbox")).toEqual(
      restart(`${ROOT}/fixtures/seeds/greeted/seed.yaml changed`),
    )
  })

  it("restarts for the manifest and the package.json of a plugin", () => {
    expect(of("/work/plugins/gitlab", "daive-plugin.json")).toEqual(
      restart("/work/plugins/gitlab/daive-plugin.json changed"),
    )
    expect(of(ROOT, "plugins/scripts/package.json")).toEqual(
      restart(`${ROOT}/plugins/scripts/package.json changed`),
    )
    expect(of(ROOT, "plugins/notes/daive-plugin.json")._tag).toBe("Restart")
  })

  it("does nothing for a tsconfig: Node does not read it", () => {
    expect(of("/work/plugins/gitlab", "tsconfig.json")).toEqual(none)
    expect(of("/work/plugins/gitlab", "tsconfig.build.json")).toEqual(none)
    expect(of(ROOT, "plugins/scripts/test/fixtures/tsconfig.json")).toEqual(none)
  })

  it("does nothing for src/runtime: each process it starts reads its file again", () => {
    expect(of(ROOT, "plugins/scripts/src/runtime/core.ts")).toEqual(none)
    expect(of(ROOT, "plugins/scripts/src/runtime/core.ts", "sandbox")).toEqual(none)
  })

  it("restarts for src/sandbox in a sandbox, and not in dev", () => {
    expect(of("/work/plugins/gitlab", "src/sandbox/index.ts", "sandbox")).toEqual(
      restart("/work/plugins/gitlab/src/sandbox/index.ts changed"),
    )
    expect(of("/work/plugins/gitlab", "src/sandbox/index.ts", "dev")).toEqual(none)
  })

  it("restarts for src/shared in a sandbox, where its fakes import it", () => {
    expect(of("/work/plugins/gitlab", "src/shared/filter.ts", "sandbox")._tag).toBe("Restart")
    expect(of("/work/plugins/gitlab", "src/shared/filter.ts", "dev")).toEqual(
      reload("gitlab", "src/shared/filter.ts"),
    )
  })

  it("handles a plugin without a server side: it restarts only for the one it gains", () => {
    expect(of(ROOT, "plugins/notes/src/server/index.ts")).toEqual(
      restart(`${ROOT}/plugins/notes/src/server/index.ts changed`),
    )
    expect(of(ROOT, "plugins/notes/src/shared/a.ts")).toEqual(none)
    expect(of(ROOT, "plugins/notes/src/messages.ts")).toEqual(none)
  })

  it("reloads any other file of a plugin with a server side, from its folder", () => {
    expect(of("/work/plugins/gitlab", "src/server/application/kind.ts")).toEqual(
      reload("gitlab", "src/server/application/kind.ts"),
    )
    expect(of(ROOT, "plugins/scripts/src/messages.ts", "sandbox")).toEqual(
      reload("scripts", "src/messages.ts"),
    )
    expect(of(ROOT, "plugins/scripts/src/server/a.ts")).toEqual(
      reload("scripts", "src/server/a.ts"),
    )
  })

  it("reads a plugin by folder, not by a name that begins like it", () => {
    const near: ReadonlyArray<LocalPlugin> = [
      { id: "git", directory: "/work/plugins/git", server: true },
    ]
    expect(changeOf("/work/plugins", "gitlab/src/server/a.ts", near, "dev")._tag).toBe("Restart")
  })
})

describe("batchOf", () => {
  it("is nothing for nothing", () => {
    expect(batchOf([])).toEqual({ _tag: "None" } satisfies Batch)
    expect(batchOf([none, none])).toEqual({ _tag: "None" })
  })

  it("lets one restart win, with the first why", () => {
    expect(batchOf([reload("a", "x.ts"), restart("one"), restart("two")])).toEqual({
      _tag: "Restart",
      why: "one",
    })
  })

  it("groups the reloads by plugin, in order, their files without repeats", () => {
    expect(
      batchOf([
        reload("a", "x.ts"),
        none,
        reload("b", "y.ts"),
        reload("a", "z.ts"),
        reload("a", "x.ts"),
      ]),
    ).toEqual({
      _tag: "Reload",
      plugins: [
        { id: "a", files: ["x.ts", "z.ts"] },
        { id: "b", files: ["y.ts"] },
      ],
    })
  })
})
