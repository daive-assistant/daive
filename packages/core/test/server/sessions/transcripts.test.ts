import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, assert, describe, it } from "@effect/vitest"
import {
  moveTranscript,
  projectKeyOf,
  relocatedLine,
} from "../../../src/server/sessions/adapters/transcripts.ts"

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  )

describe("Claude Code's transcripts", () => {
  it("names a folder's sessions as Claude Code does: a long path cut and hashed", () => {
    assert.strictEqual(
      projectKeyOf("/Users/ada/.daive/scripts/x_1"),
      "-Users-ada--daive-scripts-x-1",
    )
    const long = `/${"a".repeat(250)}`
    const key = projectKeyOf(long)
    assert.match(key, /^-a{199}-[0-9a-z]+$/)
    assert.notStrictEqual(projectKeyOf(`${long}b`), key)
  })

  it("tells a line's cwd as the new folder, and leaves any other line as it was", () => {
    assert.strictEqual(
      relocatedLine('{"cwd":"/a","type":"user"}', ["/a"], "/b"),
      '{"cwd":"/b","type":"user"}',
    )
    assert.strictEqual(relocatedLine('{"cwd":"/c"}', ["/a"], "/b"), '{"cwd":"/c"}')
    assert.strictEqual(relocatedLine('{"cwd": broken', ["/a"], "/b"), '{"cwd": broken')
    assert.strictEqual(relocatedLine("", ["/a"], "/b"), "")
  })

  describe("moving one", () => {
    let base = ""
    afterEach(async () => {
      if (base !== "") await rm(base, { recursive: true, force: true })
    })

    it("moves the transcript and its folder to the new folder's place, its cwd told", async () => {
      base = await realpath(await mkdtemp(join(tmpdir(), "daive-transcripts-")))
      const claude = join(base, "claude")
      const from = join(base, "scripts", ".drafts", "d-1")
      const to = join(base, "scripts", "count")
      await mkdir(from, { recursive: true })
      const source = join(claude, "projects", projectKeyOf(from))
      await mkdir(join(source, "s-1", "subagents"), { recursive: true })
      await writeFile(
        join(source, "s-1.jsonl"),
        `${JSON.stringify({ type: "user", cwd: from })}\n${JSON.stringify({ type: "summary" })}\n`,
      )
      await rename(from, to)
      await moveTranscript(claude, "s-1", from, to)
      const target = join(claude, "projects", projectKeyOf(to))
      const lines = (await readFile(join(target, "s-1.jsonl"), "utf8")).split("\n")
      assert.deepStrictEqual(JSON.parse(lines[0] ?? ""), { type: "user", cwd: to })
      assert.isTrue(await exists(join(target, "s-1", "subagents")))
      assert.isFalse(await exists(join(source, "s-1.jsonl")))
      assert.isFalse(await exists(join(source, "s-1")))
    })

    it("finds a transcript kept under another key, and minds none at all", async () => {
      base = await realpath(await mkdtemp(join(tmpdir(), "daive-transcripts-")))
      const claude = join(base, "claude")
      const elsewhere = join(claude, "projects", "-somewhere-else")
      await mkdir(elsewhere, { recursive: true })
      await writeFile(join(elsewhere, "s-2.jsonl"), "{}\n")
      await mkdir(join(base, "to"))
      await moveTranscript(claude, "s-2", join(base, "from"), join(base, "to"))
      assert.isTrue(
        await exists(join(claude, "projects", projectKeyOf(join(base, "to")), "s-2.jsonl")),
      )
      await moveTranscript(claude, "never-kept", join(base, "from"), join(base, "to"))
    })
  })
})
