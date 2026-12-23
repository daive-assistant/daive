import { assert, describe, it } from "@effect/vitest"
import { importedPackages } from "./packages.ts"

describe("importedPackages", () => {
  it("names each package once, whatever is imported of it and how", () => {
    const text = [
      `import { ReactFlow } from "@xyflow/react"`,
      `import "@xyflow/react/dist/style.css"`,
      `import type { Chart } from 'charts/types'`,
      `export { x } from "again"`,
      `const later = import("later")`,
    ].join("\n")
    assert.deepStrictEqual(importedPackages([text, `import "charts"`]), [
      "@xyflow/react",
      "again",
      "charts",
      "later",
    ])
  })

  it("names none for a file of the template, an address or half a name", () => {
    const text = [
      `import { Row } from "./parts/Row"`,
      `import x from "../x"`,
      `import y from "/etc/hosts"`,
      `import z from "https://example.com/z.js"`,
      `import a from "@xyflow"`,
      `import b from ""`,
      `import c from "unfinished`,
    ].join("\n")
    assert.deepStrictEqual(importedPackages([text]), [])
  })
})
