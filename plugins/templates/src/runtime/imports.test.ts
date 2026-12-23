import { assert, describe, it } from "@effect/vitest"
import { resolveImport } from "./imports.ts"

const FILES = new Set(["src/index.tsx", "src/parts/Row.tsx", "src/parts/index.ts", "src/look.css"])
const PACKAGES = new Set(["charts", "@scope/flow"])
const from = (specifier: string, importer = "src/index.tsx") =>
  resolveImport(FILES, PACKAGES, importer, specifier)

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

  it("lets in the packages the project lists, and the files in them", () => {
    for (const [specifier, name] of [
      ["charts", "charts"],
      ["charts/dist/style.css", "charts"],
      ["@scope/flow", "@scope/flow"],
      ["@scope/flow/dist/index.js", "@scope/flow"],
    ] as const) {
      assert.deepStrictEqual(from(specifier), { _tag: "Package", name, specifier })
    }
  })

  it("refuses what leaves a package, or is one the project does not list", () => {
    for (const one of [
      "charts/../secret",
      "charts/..",
      "charts/dist/../../secret",
      "charts/./x",
      "charts//etc/hosts",
      "charts/",
      "charts\\..\\secret",
      "charts/\0x",
      "charts2",
      "@scope",
      "@scope/other",
      "@scope/../charts",
      "@scope/flow/../../secret",
    ]) {
      assert.strictEqual(from(one)._tag, "Refused", one)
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
