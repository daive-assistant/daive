import { execFileSync } from "node:child_process"
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll } from "vitest"

const folder = realpathSync(mkdtempSync(join(tmpdir(), "daive-session-folder-")))
const git = (...args: ReadonlyArray<string>) =>
  execFileSync("git", ["-c", "user.name=Me", "-c", "user.email=me@example.com", ...args], {
    cwd: folder,
    stdio: "ignore",
  })
writeFileSync(join(folder, "README.md"), "# A project\n")
git("init", "--quiet", "--initial-branch=main")
git("add", "--all")
git("-c", "commit.gpgsign=false", "commit", "--quiet", "--no-verify", "--message", "Initial commit")

afterAll(() => rmSync(folder, { recursive: true, force: true }))

/**
 * A folder for sessions to work in: a repository of its own with one commit, one per test file.
 * Never this checkout: each turn snapshots its repository, untracked files included, so a test
 * would slow down with whatever the person keeps here.
 */
export const SESSION_FOLDER: string = folder
