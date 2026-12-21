import { describe, expect, it } from "@effect/vitest"
import { placesOf, versionOf } from "./Programs.ts"

const PATH = "/sandbox/bin:./node_modules/.bin:/usr/bin/"

describe("placesOf", () => {
  it("looks for code, cursor, code-insiders and codium in that order, on the absolute folders of the PATH", () => {
    expect(placesOf("test", PATH, "/home/me").map((place) => place.path)).toEqual([
      "/sandbox/bin/code",
      "/usr/bin/code",
      "/sandbox/bin/cursor",
      "/usr/bin/cursor",
      "/sandbox/bin/code-insiders",
      "/usr/bin/code-insiders",
      "/sandbox/bin/codium",
      "/usr/bin/codium",
    ])
  })

  it("never reads my machine's applications in a test or a sandbox", () => {
    for (const mode of ["test", "sandbox"] as const) {
      const paths = placesOf(mode, PATH, "/home/me").map((place) => place.path)
      expect(paths.some((path) => path.includes("Applications"))).toBe(false)
      expect(
        paths.every((path) => path.startsWith("/sandbox/bin/") || path.startsWith("/usr/bin/")),
      ).toBe(true)
    }
  })

  it("adds the known places in production, after the PATH", () => {
    const paths = placesOf("production", "/usr/bin", "/home/me").map((place) => place.path)
    expect(paths.slice(0, 4)).toEqual([
      "/usr/bin/code",
      "/usr/bin/cursor",
      "/usr/bin/code-insiders",
      "/usr/bin/codium",
    ])
    expect(paths).toContain("/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code")
    expect(paths).toContain("/home/me/Applications/Cursor.app/Contents/Resources/app/bin/cursor")
  })

  it("looks nowhere without a PATH", () => {
    expect(placesOf("sandbox", undefined, undefined)).toEqual([])
  })
})

describe("versionOf", () => {
  it("reads the first line of --version", () => {
    expect(versionOf("1.151.0\nabc\narm64\n")).toBe("1.151.0")
    expect(versionOf("")).toBeNull()
  })
})
