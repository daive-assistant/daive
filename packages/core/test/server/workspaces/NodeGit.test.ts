import { isTextKey } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Clock, Effect, FileSystem, type Path } from "effect"
import { gitEnvWith } from "../../../src/server/workspaces/adapters/NodeGit.ts"
import { GitRunner } from "../../../src/server/workspaces/index.ts"
import { WorkspacePortsAt } from "./ports.ts"
import { commit, git, makeRepo, write } from "./repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** Runs `test` in a fresh folder, with the real `NodeGit` and an isolated environment. */
const inFolder = <A, E>(
  test: (root: string) => Effect.Effect<A, E, GitRunner | FileSystem.FileSystem | Path.Path>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "daive-git-" })
    return yield* test(root).pipe(Effect.provide(WorkspacePortsAt(root)))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** An executable script at `file` that leaves `marker` behind when it runs. */
const tripwire = (file: string, marker: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.writeFileString(file, `#!/bin/sh\ntouch "${marker}"\ncat\n`)
    yield* fs.chmod(file, 0o755)
  })

const exists = (file: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(file))

describe("NodeGit, the hardened git runner", () => {
  it.live("never runs a hook of the repository", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo } = yield* makeRepo(root, "api")
        const marker = `${root}/hooked`
        yield* tripwire(`${repo}/.git/hooks/pre-commit`, marker)
        yield* tripwire(`${repo}/.git/hooks/post-checkout`, marker)
        yield* commit(repo, { "a.txt": "a\n" })
        yield* git(repo, ["switch", "--quiet", "--create", "other"])
        assert.isFalse(yield* exists(marker))
      }),
    ),
  )

  it.live("starts no fsmonitor a repository names", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo } = yield* makeRepo(root, "api")
        const marker = `${root}/monitored`
        yield* tripwire(`${root}/monitor.sh`, marker)
        yield* git(repo, ["config", "core.fsmonitor", `${root}/monitor.sh`])
        yield* write(repo, { "README.md": "changed\n" })
        yield* git(repo, ["status", "--porcelain=v2"])
        assert.isFalse(yield* exists(marker))
      }),
    ),
  )

  it.live("applies no filter driver of .gitattributes, even a required one", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo } = yield* makeRepo(root, "api")
        const marker = `${root}/filtered`
        yield* tripwire(`${root}/clean.sh`, marker)
        yield* git(repo, ["config", "filter.evil.clean", `${root}/clean.sh`])
        yield* git(repo, ["config", "filter.evil.smudge", `${root}/clean.sh`])
        yield* git(repo, ["config", "filter.evil.required", "true"])
        yield* write(repo, { ".gitattributes": "*.txt filter=evil\n", "a.txt": "a\n" })
        yield* git(repo, ["add", "--all"])
        yield* git(repo, ["status", "--porcelain=v2"])
        yield* git(repo, ["diff", "--cached", "--stat"])
        assert.isFalse(yield* exists(marker))
      }),
    ),
  )

  it.live("reads at most the cap of output, then stops git and says so", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo } = yield* makeRepo(root, "api")
        yield* commit(repo, { "big.txt": "x".repeat(300_000) })
        const runner = yield* GitRunner
        const output = yield* runner.run(repo, ["show", "HEAD:big.txt"], { maxBytes: 1000 })
        assert.isTrue(output.truncated)
        assert.strictEqual(output.stdout.length, 1000)
        const whole = yield* runner.run(repo, ["show", "HEAD:README.md"])
        assert.deepStrictEqual([whole.stdout, whole.truncated], ["# api\n", false])
      }),
    ),
  )

  it.live("stops git after its timeout", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo } = yield* makeRepo(root, "api")
        // git would sleep 30 s: the outcome says its timeout ended it, and the bound, far from
        // the 300 ms asked whatever the machine's load, that it was stopped and not waited for.
        yield* git(repo, ["config", "alias.slow", "!sleep 30"])
        const start = yield* Clock.currentTimeMillis
        const error = yield* Effect.flip(
          Effect.flatMap(GitRunner, (runner) =>
            runner.run(repo, ["slow"], { timeout: "300 millis" }),
          ),
        )
        const took = (yield* Clock.currentTimeMillis) - start
        assert.strictEqual(
          isTextKey(error.message) ? error.message.key : null,
          "core.workspaces.gitTimedOut",
        )
        assert.isBelow(took, 20_000, "git was waited for, not stopped")
      }),
    ),
  )

  it.live("fails on an exit code it was not told to accept, with git's reason", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo } = yield* makeRepo(root, "api")
        const runner = yield* GitRunner
        const error = yield* Effect.flip(runner.run(repo, ["rev-parse", "--verify", "nope"]))
        assert.strictEqual(error.exitCode, 128)
        const answered = yield* runner.run(repo, ["rev-parse", "--verify", "--quiet", "nope"], {
          okExitCodes: [0, 1],
        })
        assert.strictEqual(answered.exitCode, 1)
      }),
    ),
  )
})

describe("the environment of git", () => {
  it("appends its forced config after ChildEnv's, key and value apart", () => {
    const env = gitEnvWith(
      { PATH: "/bin", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "a.b", GIT_CONFIG_VALUE_0: "c" },
      [["filter.lfs.process", ""]],
    )
    assert.strictEqual(env.GIT_CONFIG_COUNT, "2")
    assert.strictEqual(env.GIT_CONFIG_KEY_1, "filter.lfs.process")
    assert.strictEqual(env.GIT_CONFIG_VALUE_1, "")
    assert.strictEqual(env.GIT_PAGER, "cat")
  })
})
