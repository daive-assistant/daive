import { describe, expect, it } from "vitest"
import {
  chunkNameOf,
  chunkNames,
  devtoolsExportOf,
  isVendor,
  pluginsModuleOf,
  SOURCES_MARK,
  withSources,
} from "./pluginsModule.ts"

const todo = {
  id: "todo",
  entries: {
    web: "/repo/plugins/todo/src/web/index.tsx",
    messages: "/repo/plugins/todo/src/messages.ts",
  },
}
const quiet = { id: "quiet", entries: {} }
const words = { id: "words", entries: { messages: "/repo/plugins/words/src/messages.ts" } }

describe("devtoolsExportOf", () => {
  it("is a lazy import of the Devtools when the build is given them, null otherwise", () => {
    expect(devtoolsExportOf("/repo/packages/sandbox/src/web/index.ts")).toBe(
      'export const devtools = () => import("/repo/packages/sandbox/src/web/index.ts")\n',
    )
    expect(devtoolsExportOf(undefined)).toBe("export const devtools = null\n")
  })
})

describe("pluginsModuleOf", () => {
  it("writes one lazy import per part a plugin has, by its id", () => {
    expect(pluginsModuleOf([todo, quiet, words])).toBe(
      [
        "export const plugins = new Map([",
        '  ["todo", { web: () => import("/repo/plugins/todo/src/web/index.tsx"), messages: () => import("/repo/plugins/todo/src/messages.ts") }],',
        '  ["words", { messages: () => import("/repo/plugins/words/src/messages.ts") }],',
        "])",
        "",
      ].join("\n"),
    )
  })

  it("writes an empty map for a project without plugins", () => {
    expect(pluginsModuleOf([])).toBe("export const plugins = new Map([\n\n])\n")
  })
})

describe("withSources", () => {
  const css = `@import "x";\n${SOURCES_MARK}\n.a{}`

  it("names each folder from the stylesheet's own, in place of the mark", () => {
    expect(
      withSources(css, "/repo/apps/web/src/index.css", [
        "/repo/packages/sdk/src/web",
        "/repo/plugins/todo",
        "/elsewhere/node_modules/@daive/plugin-x",
      ]),
    ).toBe(
      [
        '@import "x";',
        '@source "../../../packages/sdk/src/web";',
        '@source "../../../plugins/todo";',
        '@source "../../../../elsewhere/node_modules/@daive/plugin-x";',
        ".a{}",
      ].join("\n"),
    )
  })

  it("gives nothing for a stylesheet without the mark, so that its build fails", () => {
    expect(
      withSources('@import "x";', "/repo/apps/web/src/index.css", ["/repo/plugins/todo"]),
    ).toBe(undefined)
  })
})

describe("chunkNames", () => {
  it("names the file of each part by its plugin", () => {
    expect([...chunkNames([todo, quiet, words])]).toEqual([
      ["/repo/plugins/todo/src/web/index.tsx", "plugin-todo"],
      ["/repo/plugins/todo/src/messages.ts", "plugin-todo-messages"],
      ["/repo/plugins/words/src/messages.ts", "plugin-words-messages"],
    ])
  })
})

describe("chunkNameOf", () => {
  const names = chunkNames([todo, words])

  it("names a chunk by the part it stands for, else by the part it holds", () => {
    expect(chunkNameOf(names, { facadeModuleId: todo.entries.web, moduleIds: [] })).toBe(
      "plugin-todo",
    )
    expect(
      chunkNameOf(names, {
        facadeModuleId: null,
        moduleIds: ["/repo/plugins/todo/src/web/Page.tsx", todo.entries.web],
      }),
    ).toBe("plugin-todo")
  })

  it("leaves a chunk that holds no part to its own name", () => {
    expect(
      chunkNameOf(names, { facadeModuleId: "/repo/apps/web/src/main.tsx", moduleIds: [] }),
    ).toBe(undefined)
  })
})

describe("isVendor", () => {
  it("is a library under node_modules, wherever pnpm put it", () => {
    expect(isVendor("/p/node_modules/.pnpm/react@19.3.1/node_modules/react/index.js")).toBe(true)
    expect(isVendor("/p/node_modules/yaml/dist/index.js")).toBe(true)
  })

  it("is not Daive's own code, in a checkout or installed in a project", () => {
    expect(isVendor("/repo/plugins/todo/src/web/index.tsx")).toBe(false)
    expect(isVendor("/repo/apps/web/src/main.tsx")).toBe(false)
    expect(
      isVendor(
        "/p/node_modules/.pnpm/@daive+plugin-todo@1.0.0/node_modules/@daive/plugin-todo/dist/web/index.js",
      ),
    ).toBe(false)
    expect(isVendor("/p/node_modules/@daive/components/dist/index.js")).toBe(false)
  })
})
