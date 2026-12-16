import { assert, describe, it } from "@effect/vitest"
import { exportedSandboxEntry } from "../../src/server/index.ts"

describe("exportedSandboxEntry", () => {
  it("reads the sandbox entry a package exports, as a file or one object of conditions", () => {
    assert.strictEqual(
      exportedSandboxEntry({ "./sandbox": "./src/sandbox/index.ts" }),
      "./src/sandbox/index.ts",
    )
    assert.strictEqual(
      exportedSandboxEntry({ "./sandbox": { default: "./dist/sandbox.js" } }),
      "./dist/sandbox.js",
    )
    assert.strictEqual(
      exportedSandboxEntry({ "./sandbox": { import: "./dist/sandbox.js" } }),
      "./dist/sandbox.js",
    )
  })

  it("says when there is none, and refuses one that is not a file of the package", () => {
    assert.isUndefined(exportedSandboxEntry({ "./server": "./src/server/index.ts" }))
    assert.isUndefined(exportedSandboxEntry("./index.js"))
    assert.isNull(exportedSandboxEntry({ "./sandbox": "../elsewhere.ts" }))
    assert.isNull(exportedSandboxEntry({ "./sandbox": "./a/../../b.ts" }))
    assert.isNull(exportedSandboxEntry({ "./sandbox": ["./a.ts"] }))
  })
})
