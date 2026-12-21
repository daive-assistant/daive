import { isTextKey } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Clock, Effect, FileSystem, Layer, type Path, PlatformError } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { ChildEnvIsolated, isolatedUserHome } from "../../../src/server/platform/index.ts"
import {
  binaryIn,
  filtersOff,
  gitEnvWith,
  mergeDriversOff,
  PERSON_SCOPES,
} from "../../../src/server/workspaces/adapters/NodeGit.ts"
import { GitRunner, NodeGit } from "../../../src/server/workspaces/index.ts"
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

describe("merge drivers (merge-tree)", () => {
  /**
   * A repository whose config names `merge.evil.driver` (a tripwire), and two commits that change
   * the same line of `a.txt` from the base. Gives the three commits and the marker.
   */
  const twoSides = (root: string) =>
    Effect.gen(function* () {
      const { repo } = yield* makeRepo(root, "api")
      const marker = `${root}/merged`
      yield* tripwire(`${root}/driver.sh`, marker)
      yield* git(repo, ["config", "merge.evil.driver", `${root}/driver.sh %O %A %B`])
      yield* git(repo, ["config", "merge.default", "evil"])
      yield* commit(repo, { "a.txt": "one\ntwo\nthree\n" })
      const base = (yield* git(repo, ["rev-parse", "HEAD"])).trim()
      yield* commit(repo, { "a.txt": "one\nTWO\nthree\n" })
      const ours = (yield* git(repo, ["rev-parse", "HEAD"])).trim()
      yield* git(repo, ["switch", "--quiet", "--create", "theirs", base])
      yield* commit(repo, { "a.txt": "one\n2\nthree\n" })
      const theirs = (yield* git(repo, ["rev-parse", "HEAD"])).trim()
      return { repo, marker, base, ours, theirs }
    })

  const mergeTree = (repo: string, base: string, ours: string, theirs: string) =>
    Effect.flatMap(GitRunner, (runner) =>
      runner.run(
        repo,
        ["merge-tree", "--write-tree", "-z", "--messages", `--merge-base=${base}`, ours, theirs],
        { okExitCodes: [0, 1] },
      ),
    )

  it.live("never runs one a .gitattributes asks for: the lines conflict", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo, marker, base, ours, theirs } = yield* twoSides(root)
        yield* write(repo, { ".gitattributes": "*.txt merge=evil\n" })
        const output = yield* mergeTree(repo, base, ours, theirs)
        assert.strictEqual(output.exitCode, 1)
        assert.include(output.stdout, "a.txt")
        assert.isFalse(yield* exists(marker))
        // The conflict is written diff3: the base's lines are in it.
        const tree = output.stdout.split("\0")[0] ?? ""
        const merged = yield* git(repo, ["cat-file", "blob", `${tree}:a.txt`])
        assert.include(merged, `||||||| ${base}\ntwo\n`)
      }),
    ),
  )

  it.live("never runs one .git/info/attributes asks for: it fails, so the lines conflict", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo, marker, base, ours, theirs } = yield* twoSides(root)
        yield* write(repo, { ".git/info/attributes": "*.txt merge=evil\n" })
        const output = yield* mergeTree(repo, base, ours, theirs)
        assert.strictEqual(output.exitCode, 1)
        assert.isFalse(yield* exists(marker))
      }),
    ),
  )

  it.live(
    "starts the binary git names as its own, and `git` again once that one no longer starts",
    () =>
      inFolder((root) =>
        Effect.gen(function* () {
          const { repo } = yield* makeRepo(root, "api")
          const real = yield* Effect.provide(
            ChildProcessSpawner.ChildProcessSpawner,
            NodeServices.layer,
          )
          const started: Array<string> = []
          let moved = false
          // The real spawner, but a binary other than `git` no longer starts once `moved`.
          const spawner = ChildProcessSpawner.make((command) => {
            const path = command._tag === "StandardCommand" ? command.command : "piped"
            started.push(path)
            return moved && path !== "git"
              ? Effect.fail(
                  PlatformError.systemError({ _tag: "NotFound", module: "test", method: "spawn" }),
                )
              : real.spawn(command)
          })
          const runner = yield* Effect.provide(
            GitRunner,
            // Fresh: the folder's own runner is built already.
            Layer.fresh(NodeGit.layer).pipe(
              Layer.provide(ChildEnvIsolated(root)),
              Layer.provide(Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner)),
            ),
          )
          const top = (yield* runner.run(repo, ["rev-parse", "--show-toplevel"])).stdout.trim()
          const own = started.at(-1) ?? ""
          assert.isTrue(own.startsWith("/") && own.endsWith("/git"), own)
          assert.strictEqual(started.filter((path) => path === own).length, 2)
          moved = true
          // It never started: run once with `git` of `PATH`, and looked up again by the next one.
          assert.strictEqual(
            (yield* runner.run(repo, ["rev-parse", "--show-toplevel"])).stdout.trim(),
            top,
          )
          assert.deepStrictEqual(started.slice(-2), [own, "git"])
          // Looked up again: the one git names still does not start, so `git` it is.
          yield* runner.run(repo, ["rev-parse", "--show-toplevel"])
          assert.deepStrictEqual(started.slice(-4), ["git", "git", own, "git"])
        }),
      ),
  )

  it("finds git's own binary in what `--exec-path` says, an absolute folder only", () => {
    assert.strictEqual(binaryIn("/usr/lib/git-core\n"), "/usr/lib/git-core/git")
    assert.isNull(binaryIn("libexec/git-core\n"))
    assert.isNull(binaryIn(""))
    assert.isNull(binaryIn("/a\n/b\n"))
  })

  it("turns every driver named into a command that fails", () => {
    const off = mergeDriversOff(["merge.evil.driver", "merge.Other.driver", ""].join("\0"))
    assert.deepStrictEqual(off.slice(3), [
      ["merge.evil.driver", "exit 1"],
      ["merge.Other.driver", "exit 1"],
    ])
    assert.deepStrictEqual(off.slice(0, 2), [
      ["merge.conflictStyle", "diff3"],
      ["merge.default", "text"],
    ])
  })
})

describe("filter drivers on a checkout (NodeGit.layerForPerson)", () => {
  /**
   * A repository whose `*.txt` go through `upper`, a harmless smudge filter of the person's own
   * global config (it upper-cases), and whose `*.md` go through `evil`, a tripwire the repository's
   * own config names. Gives the repository and the tripwire's marker.
   */
  const filtered = (root: string) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { repo } = yield* makeRepo(root, "api")
      yield* fs.writeFileString(`${root}/upper.sh`, "#!/bin/sh\ntr a-z A-Z\n")
      yield* fs.chmod(`${root}/upper.sh`, 0o755)
      yield* fs.writeFileString(
        `${isolatedUserHome(root)}/.gitconfig`,
        `[filter "upper"]\n\tsmudge = ${root}/upper.sh\n\tclean = cat\n`,
      )
      const marker = `${root}/filtered`
      yield* tripwire(`${root}/evil.sh`, marker)
      yield* git(repo, ["config", "filter.evil.smudge", `${root}/evil.sh`])
      yield* commit(repo, {
        ".gitattributes": "*.txt filter=upper\n*.md filter=evil\n",
        "a.txt": "lfs\n",
        "b.md": "b\n",
      })
      return { repo, marker }
    })

  it.live("runs the person's own drivers on `worktree add`, never the repository's", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo, marker } = yield* filtered(root)
        const runner = yield* Effect.provide(
          GitRunner,
          NodeGit.layerForPerson.pipe(
            Layer.provide(ChildEnvIsolated(root)),
            Layer.provide(NodeServices.layer),
          ),
        )
        yield* runner.run(repo, ["worktree", "add", "--quiet", "-b", "w", `${root}/w`])
        const fs = yield* FileSystem.FileSystem
        assert.strictEqual(yield* fs.readFileString(`${root}/w/a.txt`), "LFS\n")
        assert.strictEqual(yield* fs.readFileString(`${root}/w/b.md`), "b\n")
        assert.isFalse(yield* exists(marker))
        // A read still runs none.
        yield* runner.run(`${root}/w`, ["status", "--porcelain=v2"])
        assert.isFalse(yield* exists(marker))
      }),
    ),
  )

  it.live("runs none in the sandbox and the tests (NodeGit.layer)", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const { repo, marker } = yield* filtered(root)
        yield* git(repo, ["worktree", "add", "--quiet", "-b", "w", `${root}/w`])
        const fs = yield* FileSystem.FileSystem
        assert.strictEqual(yield* fs.readFileString(`${root}/w/a.txt`), "lfs\n")
        assert.isFalse(yield* exists(marker))
      }),
    ),
  )

  it("keeps on only a driver every key of which is the person's", () => {
    const listing = [
      "global",
      "filter.lfs.smudge",
      "system",
      "filter.lfs.process",
      "global",
      "filter.both.smudge",
      "local",
      "filter.both.clean",
      "local",
      "filter.evil.smudge",
      "",
    ].join("\0")
    const off = (keep?: ReadonlySet<string>) =>
      [...new Set(filtersOff(listing, keep).map(([key]) => key.split(".")[1]))].sort()
    assert.deepStrictEqual(off(PERSON_SCOPES), ["both", "evil"])
    assert.deepStrictEqual(off(), ["both", "evil", "lfs"])
  })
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
