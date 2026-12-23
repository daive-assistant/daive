import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { type FakeMessage, initialWorld, WORLD_KEY } from "../src/sandbox/world.ts"
import type { Watch } from "../src/shared/index.ts"

/** A home for a sandbox under test, which the test may look into: gone with its scope. */
export const temporaryHome = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "daive-slack-"))),
  (home) => Effect.promise(() => rm(home, { recursive: true, force: true, maxRetries: 3 })),
)

/** Every file of `home`, with its bytes as text; one that went meanwhile is left out. */
export const filesOf = (home: string) =>
  Effect.promise(async () => {
    const entries = await readdir(home, { recursive: true, withFileTypes: true })
    const files = entries.filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name))
    const read = await Promise.all(
      files.map((path) =>
        readFile(path, "latin1").then(
          (text) => [{ path: path.slice(home.length + 1), text }],
          () => [],
        ),
      ),
    )
    return read.flat()
  })

/** A watch of `channel`, as the form of a channel I follow would make it. */
export const watchOf = (channel: string, more: Partial<Watch> = {}): Watch => ({
  version: 1,
  channel,
  agent: "follow-a-channel",
  workspace: "api",
  quietMs: 60_000,
  atMostMs: 300_000,
  perDay: 40,
  brief: null,
  replies: [],
  ...more,
})

/** Has the channel of `watch` followed by the Daive of `home`, by the file it keeps. */
export const follow = (home: string, watch: Watch) =>
  Effect.promise(async () => {
    const folder = join(home, "data", "slack", "watches")
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, `${watch.channel}.json`), JSON.stringify(watch))
  })

/** Has the Daive of `home` start with `threads` opened already, by the file it keeps. */
export const openedBefore = (
  home: string,
  threads: ReadonlyArray<{ readonly id: string; readonly space: string; readonly at: number }>,
) =>
  Effect.promise(async () => {
    const folder = join(home, "data", "slack")
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, "opened.json"), JSON.stringify({ version: 1, threads }))
  })

/** Has the fake Slack of `home` hold `messages` too, before it first starts. */
export const wroteBefore = (home: string, messages: ReadonlyArray<FakeMessage>) =>
  Effect.promise(async () => {
    const folder = join(home, "fakes", "slack")
    const world = initialWorld(Date.now())
    await mkdir(folder, { recursive: true })
    await writeFile(
      join(folder, `${WORLD_KEY}.json`),
      JSON.stringify({
        version: 1,
        value: { ...world, messages: [...messages, ...world.messages] },
      }),
    )
  })
