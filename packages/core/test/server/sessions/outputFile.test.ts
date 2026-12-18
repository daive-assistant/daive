import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  OUTPUT_FILE_BYTES,
  readOutputFile,
} from "../../../src/server/sessions/adapters/outputFile.ts"
import { taskOutputOf } from "../../../src/server/sessions/adapters/sdkTranslation.ts"

/*
 * The file a report names for what a command printed (spec 04, step 6): read only as a plain file
 * under the folders Claude Code writes in, the end of it, 8 kB at most.
 */

let root: string
let outside: string

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "daive-output-"))
  outside = await mkdtemp(join(tmpdir(), "daive-outside-"))
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(outside, { recursive: true, force: true })
})

describe("readOutputFile", () => {
  it("reads a plain file under a root", async () => {
    const file = join(root, "plain.output")
    await writeFile(file, "hello\nworld\n")
    expect(await readOutputFile(file, [root])).toEqual({
      output: "hello\nworld\n",
      totalBytes: 12,
      truncated: false,
    })
  })

  it("reads the last 8 kB of a longer one, and not half of a character", async () => {
    const file = join(root, "long.output")
    // 'é' takes two bytes: the cut falls in the middle of one.
    await writeFile(file, `x${"é".repeat(OUTPUT_FILE_BYTES)}end`)
    const read = await readOutputFile(file, [root])
    if (read === null || read === "refused") throw new Error("not read")
    expect(read.truncated).toBe(true)
    expect(read.totalBytes).toBe(1 + 2 * OUTPUT_FILE_BYTES + 3)
    expect(read.output.endsWith("éend")).toBe(true)
    expect(read.output).not.toContain("\uFFFD")
    expect(Buffer.byteLength(read.output)).toBeLessThanOrEqual(OUTPUT_FILE_BYTES)
  })

  it("says nothing is there for a file that is gone", async () => {
    expect(await readOutputFile(join(root, "gone.output"), [root])).toBeNull()
    expect(await readOutputFile(join(root, "no", "such", "dir"), [root])).toBeNull()
  })

  it("refuses a link, even one to a file under a root", async () => {
    const target = join(root, "target.output")
    await writeFile(target, "secret\n")
    const link = join(root, "link.output")
    await symlink(target, link)
    expect(await readOutputFile(link, [root])).toBe("refused")
  })

  it("refuses a path outside the roots, and one that gets out through a link on the way", async () => {
    const stray = join(outside, "stray.output")
    await writeFile(stray, "elsewhere\n")
    expect(await readOutputFile(stray, [root])).toBe("refused")
    expect(await readOutputFile("/etc/hosts", [root])).toBe("refused")
    // A folder of the root that is a link to somewhere else.
    const door = join(root, "door")
    await symlink(outside, door)
    expect(await readOutputFile(join(door, "stray.output"), [root])).toBe("refused")
    // A root that is not there holds nothing.
    expect(await readOutputFile(stray, [join(outside, "absent")])).toBe("refused")
  })

  it("refuses what is not a plain file, and what is not an absolute path", async () => {
    const folder = join(root, "folder.output")
    await mkdir(folder)
    expect(await readOutputFile(folder, [root])).toBe("refused")
    expect(await readOutputFile("relative.output", [root])).toBe("refused")
    expect(await readOutputFile(`${root}/a\0b`, [root])).toBe("refused")
  })
})

describe("taskOutputOf", () => {
  it("reads what the hidden method answers, with care", () => {
    expect(taskOutputOf({ output: "a", total_bytes: 9, truncated: true, task_id: "t" })).toEqual({
      output: "a",
      totalBytes: 9,
      truncated: true,
    })
    expect(taskOutputOf({ output: "" })).toEqual({ output: "", totalBytes: null, truncated: false })
    for (const answer of [
      null,
      undefined,
      "text",
      3,
      {},
      { output: 4 },
      { output: "a", total_bytes: "9" },
    ]) {
      expect(taskOutputOf(answer), JSON.stringify(answer)).toBeNull()
    }
  })
})
