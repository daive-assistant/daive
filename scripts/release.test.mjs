import { describe, expect, it } from "vitest"
import { failedFilesOf, inOrder, optionsOf, tagOf, testsAgain } from "./release.mjs"

const one = (name, dependencies = {}, peerDependencies = {}) => ({
  json: { name, dependencies, peerDependencies },
})

describe("tagOf: the tag a version is published under", () => {
  it("is the prerelease's name, or latest", () => {
    expect(tagOf("0.1.0-alpha.0")).toBe("alpha")
    expect(tagOf("1.0.0-rc.2+build.5")).toBe("rc")
    expect(tagOf("0.1.0")).toBe("latest")
    expect(tagOf("0.1.0+build-5")).toBe("latest")
  })

  it("never gives latest to a prerelease", () => {
    for (const version of ["0.1.0-0", "0.1.0-latest.1", "0.1.0-1alpha"]) {
      expect(() => tagOf(version), version).toThrow(/names no tag/)
    }
  })
})

describe("inOrder: the packages, each after those it needs", () => {
  it("puts what others need first, peers included, and leaves out what is not of the list", () => {
    const packages = [
      one("core", { sdk: "*", effect: "*" }),
      one("sandbox", { core: "*", sdk: "*" }),
      one("plugin", {}, { sdk: "*" }),
      one("sdk", { react: "*" }),
    ]
    const names = inOrder(packages).map(({ json }) => json.name)
    expect(names).toEqual(["sdk", "core", "plugin", "sandbox"])
  })

  it("says two that need each other", () => {
    expect(() => inOrder([one("a", { b: "*" }), one("b", { a: "*" })])).toThrow(
      /a, b need each other/,
    )
  })
})

describe("optionsOf: what the command is asked", () => {
  it("publishes on npm, or on a registry of this machine", () => {
    expect(optionsOf(["--dry-run"])).toEqual({
      dry: true,
      registry: "https://registry.npmjs.org/",
      proven: null,
    })
    expect(optionsOf(["--registry", "http://127.0.0.1:4873"]).registry).toBe(
      "http://127.0.0.1:4873/",
    )
    for (const url of [
      "https://example.com",
      "http://example.com",
      "http://127.0.0.1.example.com",
    ]) {
      expect(() => optionsOf(["--registry", url]), url).toThrow(/of this machine/)
    }
  })

  it("takes the folder of the archives already proven", () => {
    expect(optionsOf(["--proven", "/tmp/archives"])).toMatchObject({
      dry: false,
      proven: "/tmp/archives",
    })
  })

  it("refuses an option it does not know, or without its value", () => {
    for (const options of [["--dry"], ["now"], ["--registry"], ["--proven"]]) {
      expect(() => optionsOf(options), options.join(" ")).toThrow()
    }
  })
})

describe("failedFilesOf: the files Vitest's report says failed", () => {
  it("names them from the root, and none without a report", () => {
    const report = {
      testResults: [
        { name: "/repo/plugins/b/test/b.test.ts", status: "failed" },
        { name: "/repo/packages/a/a.test.ts", status: "failed" },
        { name: "/repo/packages/a/c.test.ts", status: "passed" },
      ],
    }
    expect(failedFilesOf(report, "/repo")).toEqual([
      "packages/a/a.test.ts",
      "plugins/b/test/b.test.ts",
    ])
    expect(failedFilesOf(undefined, "/repo")).toEqual([])
  })
})

describe("testsAgain: what failed runs again by itself", () => {
  /** Runs that fail these files, one after the other, then pass; `ran` keeps what each ran. */
  const runs = (...failures) => {
    const ran = []
    const run = (files) => {
      ran.push(files)
      const failed = failures.shift()
      return failed === undefined ? { passed: true, failed: [] } : { passed: false, failed }
    }
    return { ran, run }
  }
  const quiet = () => {}

  it("runs once what passes", () => {
    const { ran, run } = runs()
    expect(testsAgain(run, quiet)).toEqual([])
    expect(ran).toEqual([[]])
  })

  it("runs again only what failed, and names it once it passes", () => {
    const { ran, run } = runs(["a.test.ts", "b.test.ts"], ["b.test.ts"])
    expect(testsAgain(run, quiet)).toEqual(["a.test.ts", "b.test.ts"])
    expect(ran).toEqual([[], ["a.test.ts", "b.test.ts"], ["b.test.ts"]])
  })

  it("stops for a test that keeps failing", () => {
    const { ran, run } = runs(["a.test.ts"], ["a.test.ts"], ["a.test.ts"])
    expect(() => testsAgain(run, quiet)).toThrow(/the tests failed/)
    expect(ran).toHaveLength(3)
  })

  it("runs nothing again when many failed, or when no test did", () => {
    for (const failed of [["1", "2", "3", "4", "5", "6"], []]) {
      const { ran, run } = runs(failed)
      expect(() => testsAgain(run, quiet)).toThrow(/the tests failed/)
      expect(ran).toHaveLength(1)
    }
  })
})
