import { describe, expect, it } from "vitest"
import {
  isActive,
  isCompared,
  type WatchedSession,
  watchedOf,
} from "../../../src/server/radar/domain/watched.ts"

const session = (
  id: string,
  folder: string,
  awake: boolean,
  updatedAt = 1,
  workspace = "api",
): WatchedSession => ({ id, workspace, folder, awake, updatedAt })

describe("the folders the radar watches", () => {
  it("groups the sessions by folder, the most recent first", () => {
    const watched = watchedOf(
      [
        session("s1", "/w/a", false, 1),
        session("s2", "/w/a", true, 5),
        session("s3", "/w/b", false),
      ],
      new Set(["api"]),
    )
    const folders = watched.folders.get("api") ?? []
    expect(folders.map((folder) => [folder.folder, folder.awake, folder.sessions])).toEqual([
      ["/w/a", true, ["s2", "s1"]],
      ["/w/b", false, ["s3"]],
    ])
  })

  it("runs git for one side awake, never for two asleep nor one folder", () => {
    const one = watchedOf([session("s1", "/w/a", true)], new Set(["api"])).folders.get("api") ?? []
    expect(isActive(one, false)).toBe(false)
    const asleep =
      watchedOf(
        [session("s1", "/w/a", false), session("s2", "/w/b", false)],
        new Set(["api"]),
      ).folders.get("api") ?? []
    expect(isActive(asleep, false)).toBe(false)
    // A pair already known is read even while both sleep.
    expect(isActive(asleep, true)).toBe(true)
    const [a, b] =
      watchedOf(
        [session("s1", "/w/a", true), session("s2", "/w/b", false)],
        new Set(["api"]),
      ).folders.get("api") ?? []
    expect(a !== undefined && b !== undefined && isActive([a, b], false)).toBe(true)
    expect(a !== undefined && b !== undefined && isCompared(a, b, false)).toBe(true)
    expect(isCompared({ awake: false }, { awake: false }, false)).toBe(false)
  })

  it("keeps twelve folders at most, the awake first, the rest counted", () => {
    const sessions = Array.from({ length: 15 }, (_, at) =>
      session(`s${at}`, `/w/${String(at).padStart(2, "0")}`, at === 14, at),
    )
    const watched = watchedOf(sessions, new Set(["api"]))
    const folders = watched.folders.get("api") ?? []
    expect(folders).toHaveLength(12)
    expect(folders[0]?.folder).toBe("/w/14")
    expect(folders[1]?.folder).toBe("/w/13")
    expect(watched.leftOut).toEqual([{ workspace: "api", count: 3 }])
  })

  it("watches only the workspaces it is told", () => {
    const watched = watchedOf([session("s1", "/w/a", true, 1, "shop")], new Set(["api"]))
    expect(watched.folders.size).toBe(0)
  })
})
