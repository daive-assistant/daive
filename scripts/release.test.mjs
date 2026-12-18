import { describe, expect, it } from "vitest"
import { inOrder, registryOf, tagOf } from "./release.mjs"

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

describe("registryOf: where they go", () => {
  it("is npm, or a registry of this machine", () => {
    expect(registryOf(["--dry-run"])).toBe("https://registry.npmjs.org/")
    expect(registryOf(["--registry", "http://127.0.0.1:4873"])).toBe("http://127.0.0.1:4873/")
    for (const url of [
      "https://example.com",
      "http://example.com",
      "http://127.0.0.1.example.com",
    ]) {
      expect(() => registryOf(["--registry", url]), url).toThrow(/of this machine/)
    }
    expect(() => registryOf(["--registry"])).toThrow(/of this machine/)
  })
})
