import { assert, describe, it } from "@effect/vitest"
import { resolveImport } from "./imports.ts"

const FILES = new Set(["src/index.tsx", "src/parts/Row.tsx", "src/parts/index.ts", "src/look.css"])
const from = (specifier: string, importer = "src/index.tsx") =>
  resolveImport(FILES, importer, specifier)

describe("resolveImport", () => {
  it("finds the template's own files, their extension left out", () => {
    assert.deepStrictEqual(from("./parts/Row"), { _tag: "Own", path: "src/parts/Row.tsx" })
    assert.deepStrictEqual(from("./parts"), { _tag: "Own", path: "src/parts/index.ts" })
    assert.deepStrictEqual(from("./look.css"), { _tag: "Own", path: "src/look.css" })
    assert.deepStrictEqual(from("../index", "src/parts/Row.tsx"), {
      _tag: "Own",
      path: "src/index.tsx",
    })
  })

  it("lets React and the library in, and what JSX compiles to", () => {
    for (const one of ["react", "@daive/templates", "react/jsx-runtime"]) {
      assert.deepStrictEqual(from(one), { _tag: "Module", specifier: one })
    }
  })

  it("refuses anything else", () => {
    for (const one of [
      "react-dom",
      "react/../react-dom",
      "node:fs",
      "fs",
      "/etc/hosts",
      "file:///etc/hosts",
      "data:text/javascript,alert(1)",
      "https://example.com/x.js",
      "//example.com/x.js",
      "@daive/sdk/ui",
      "\0react",
      "../../secret.json",
      "../template.json",
      "./../../src/index.tsx/../../x",
      ".\\..\\secret",
      "./nowhere",
      "",
    ]) {
      assert.strictEqual(from(one)._tag, "Refused", one)
    }
  })
})
