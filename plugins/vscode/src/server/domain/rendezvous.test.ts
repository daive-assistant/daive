import { describe, expect, it } from "vitest"
import {
  projectNameOf,
  rendezvousOf,
  SOCKET_NAMES,
  SOCKET_PATH_MAX,
  socketOf,
} from "./rendezvous.ts"

/** A temporary folder of 64 characters, as long as macOS's own can be. */
const LONG_TMP = `/var/folders/${"x".repeat(64 - "/var/folders/".length)}`

describe("the rendezvous", () => {
  it("keeps every socket under 100 bytes, with a temporary folder of 64 characters", () => {
    expect(LONG_TMP.length).toBe(64)
    for (const mode of ["production", "sandbox", "test"] as const) {
      for (const uid of [0, 501, 4_294_967_294]) {
        const rendezvous = rendezvousOf(LONG_TMP, uid, mode, "/a/home/of/a/daive/data/vscode")
        for (const name of SOCKET_NAMES) {
          expect(Buffer.byteLength(socketOf(rendezvous, "a1b2c3d4", name))).toBeLessThanOrEqual(
            SOCKET_PATH_MAX,
          )
        }
      }
    }
  })

  it("is daive-<uid> in production only; elsewhere its mode and its home's hash", () => {
    expect(rendezvousOf("/tmp/T/", 501, "production", "/d")).toBe("/tmp/T/daive-501")
    const sandbox = rendezvousOf("/tmp/T", 501, "sandbox", "/home-a/data")
    expect(sandbox).toMatch(/^\/tmp\/T\/daive-501-sandbox-[0-9a-f]{6}$/)
    expect(rendezvousOf("/tmp/T", 501, "sandbox", "/home-b/data")).not.toBe(sandbox)
    expect(rendezvousOf("/tmp/T", 501, "test", "/home-a/data")).toMatch(/daive-501-test-/)
    for (const mode of ["sandbox", "test"] as const) {
      expect(rendezvousOf("/tmp/T", 501, mode, "/d").endsWith("/daive-501")).toBe(false)
    }
  })

  it("falls back on /tmp when the temporary folder makes a socket too long", () => {
    const long = `/${"t".repeat(90)}`
    expect(rendezvousOf(long, 501, "production", "/d")).toBe("/tmp/daive-501")
    expect(rendezvousOf(long, 501, "sandbox", "/d")).toMatch(/^\/tmp\/daive-501-sandbox-/)
    expect(rendezvousOf("/short", 501, "production", "/d")).toBe("/short/daive-501")
  })

  it("names the project by its folder in production, by the mode elsewhere", () => {
    expect(projectNameOf("production", "/Users/me/team/vscode")).toBe("team")
    expect(projectNameOf("sandbox", "/tmp/home/authored/vscode")).toBe("sandbox")
  })
})
