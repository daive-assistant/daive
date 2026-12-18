import { describe, expect, it } from "vitest"
import { type AppComposer, type AppHost, hostFor } from "./host.tsx"

/** An app whose composers take everything, and say who wrote what. */
const appWith = (written: Array<string>): AppHost => {
  const composer: AppComposer = {
    insert: (plugin, session, text) => {
      written.push(`${plugin}:${session}:${text}`)
      return true
    },
    focus: (session) => session === "s1",
    current: () => "s1",
  }
  return { composer } as unknown as AppHost
}

describe("the host's composer", () => {
  it("signs what a plugin inserts, and refuses an insertion outside a plugin", () => {
    const written: Array<string> = []
    const app = appWith(written)
    expect(hostFor(app, "linear").composer.insert("s1", "ENG-7")).toBe(true)
    expect(hostFor(app, null).composer.insert("s1", "ENG-7")).toBe(false)
    expect(written).toEqual(["linear:s1:ENG-7"])
  })

  it("focuses and names the current composer for anyone", () => {
    const outside = hostFor(appWith([]), null)
    expect(outside.composer.focus("s1")).toBe(true)
    expect(outside.composer.focus("s2")).toBe(false)
    expect(outside.composer.current()).toBe("s1")
  })
})
