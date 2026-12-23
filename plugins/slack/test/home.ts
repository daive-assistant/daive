import { mkdtemp, readdir, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"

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
