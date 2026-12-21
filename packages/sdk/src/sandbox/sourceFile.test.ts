import { describe, expect, it } from "vitest"
import { sourceFile } from "./index.ts"

describe("sourceFile", () => {
  it("names a file next to a module of the repository under the module's own extension", async () => {
    const named = sourceFile(import.meta.url, "./index")
    expect(named).toBe(new URL("./index.ts", import.meta.url).href)
    // The very file: importing it gives this module.
    const loaded = (await import(named)) as { readonly sourceFile: unknown }
    expect(loaded.sourceFile).toBe(sourceFile)
  })

  it("names a file by a path from the module, with `.js` in a published package", () => {
    expect(sourceFile("file:///p/dist/sandbox/index.js", "../runtime/fakes/code")).toBe(
      "file:///p/dist/runtime/fakes/code.js",
    )
    expect(sourceFile("file:///p/src/sandbox/index.ts", "../runtime/fakes/code")).toBe(
      "file:///p/src/runtime/fakes/code.ts",
    )
  })
})
