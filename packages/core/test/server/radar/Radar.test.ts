import { DEFAULT_RADAR_IGNORE } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, type Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { ignoreOf } from "../../../src/server/radar/domain/ignore.ts"
import { DryMerges, type Reading } from "../../../src/server/radar/index.ts"
import { GitReads, type GitRunner, GitSnapshots } from "../../../src/server/workspaces/index.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { commit, git, makeRepo, write } from "../workspaces/repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

const SESSION = [
  "export const refresh = (token, now) => {",
  "  if (token.expiresAt < now) {",
  "    return renew(token)",
  "  }",
  "  return token",
  "}",
  "",
  "export const audience = (session) => session.audience",
  "",
  "export const scopes = (session) => session.scopes",
]

const text = (lines: ReadonlyArray<string>) => `${lines.join("\n")}\n`
const replaced = (at: number, line: string) =>
  text(SESSION.map((one, index) => (index === at ? line : one)))

type Needs = DryMerges | GitRunner | FileSystem.FileSystem | Path.Path

/**
 * A repository `api` with `src/session.ts` committed, and two worktrees of it, `fix` and `sso`,
 * each on a branch of its own. Runs `test` with the radar's git, on a fresh home.
 */
const withWorktrees = <A, E>(
  test: (folders: {
    readonly repo: string
    readonly fix: string
    readonly sso: string
    readonly home: string
  }) => Effect.Effect<A, E, Needs>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-radar-" }))
    const context = DryMerges.layer.pipe(
      Layer.provideMerge(Layer.merge(GitReads.layer, GitSnapshots.layer)),
      Layer.provideMerge(WorkspacePortsAt(root)),
      Layer.provideMerge(Home.layerAt(`${root}/home`)),
    )
    return yield* Effect.gen(function* () {
      const { repo } = yield* makeRepo(root, "api")
      yield* commit(repo, { "src/session.ts": text(SESSION) })
      yield* git(repo, ["worktree", "add", "--quiet", "-b", "fix", `${root}/fix`])
      yield* git(repo, ["worktree", "add", "--quiet", "-b", "sso", `${root}/sso`])
      return yield* test({ repo, fix: `${root}/fix`, sso: `${root}/sso`, home: `${root}/home` })
    }).pipe(Effect.provide(context))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const ignored = ignoreOf(DEFAULT_RADAR_IGNORE)

/** The dry merge of the two folders now. */
const readingOf = (a: string, b: string) =>
  Effect.gen(function* () {
    const radar = yield* DryMerges
    const left = yield* radar.snapshot("api", a)
    const right = yield* radar.snapshot("api", b)
    return yield* radar.compare("api", left, right, ignored)
  })

const clashOf = (reading: Reading) => {
  assert.strictEqual(reading._tag, "Clash")
  return reading._tag === "Clash" ? reading : null
}

/** What a repository shows of itself, and the files of its checkouts. */
const stateOf = (repo: string, checkouts: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const files = []
    for (const checkout of checkouts) {
      files.push({
        index: Buffer.from(
          yield* fs.readFile(`${repo}/.git/worktrees/${checkout.split("/").pop()}/index`),
        ).toString("base64"),
        status: yield* git(checkout, [
          "status",
          "--porcelain=v2",
          "-z",
          "--untracked-files=all",
          "--ignored",
        ]),
        listed: (yield* fs.readDirectory(checkout, { recursive: true })).toSorted(),
      })
    }
    return {
      files,
      mainIndex: Buffer.from(yield* fs.readFile(`${repo}/.git/index`)).toString("base64"),
      refs: yield* git(repo, ["for-each-ref"]),
      objects: yield* git(repo, ["count-objects", "-v"]),
      stash: yield* git(repo, ["stash", "list"]),
    }
  })

describe("the dry merge of two worktrees (DryMerges)", () => {
  it.live("finds the same lines changed, as git would write the conflict", () =>
    withWorktrees(({ fix, sso }) =>
      Effect.gen(function* () {
        yield* write(fix, { "src/session.ts": replaced(1, "  if (token.expiresAt - now < ttl) {") })
        yield* write(sso, {
          "src/session.ts": replaced(1, "  if (token.expiresAt < now && !session.sso) {"),
        })
        const clash = clashOf(yield* readingOf(fix, sso))
        const [file] = clash?.files ?? []
        assert.strictEqual(file?.path, "src/session.ts")
        assert.strictEqual(file?.kind, "content")
        assert.deepStrictEqual(file?.blocks, [
          { a: { line: 2, lines: 1 }, b: { line: 2, lines: 1 }, bothAdded: false },
        ])
        // The markers carry the ids of our trees, and the base comes with them (diff3).
        const [block] = clash?.texts ?? []
        assert.strictEqual(block?.a.text, "  if (token.expiresAt - now < ttl) {")
        assert.strictEqual(block?.b.text, "  if (token.expiresAt < now && !session.sso) {")
        assert.strictEqual(block?.base?.text, "  if (token.expiresAt < now) {")
        assert.match(clash?.seen ?? "", /^[0-9a-f]{40}$/)
      }),
    ),
  )

  it.live("keeps what it saw when one side edits elsewhere in the file, the blocks moved", () =>
    withWorktrees(({ fix, sso }) =>
      Effect.gen(function* () {
        const audience = "export const audience = (session) => session.audience ?? 'api'"
        yield* write(fix, { "src/session.ts": replaced(7, audience) })
        yield* write(sso, {
          "src/session.ts": replaced(7, "export const audience = (session) => session.sso.aud"),
        })
        const before = clashOf(yield* readingOf(fix, sso))
        assert.strictEqual(before?.files[0]?.blocks[0]?.a.line, 8)

        // A line added far above the block: the block moves down, what it shows does not.
        const moved = SESSION.map((one, index) => (index === 7 ? audience : one))
        moved.splice(2, 0, "    // renewed once")
        yield* write(fix, { "src/session.ts": text(moved) })
        const after = clashOf(yield* readingOf(fix, sso))
        assert.strictEqual(after?.files[0]?.blocks[0]?.a.line, 9)
        assert.strictEqual(after?.files[0]?.blocks[0]?.b.line, 8)
        assert.strictEqual(after?.seen, before?.seen)
      }),
    ),
  )

  it.live("finds nothing in lines far apart", () =>
    withWorktrees(({ fix, sso }) =>
      Effect.gen(function* () {
        yield* write(fix, { "src/session.ts": replaced(1, "  if (token.expiresAt <= now) {") })
        yield* write(sso, {
          "src/session.ts": replaced(9, "export const scopes = (session) => session.scopes ?? []"),
        })
        assert.strictEqual((yield* readingOf(fix, sso))._tag, "Clean")
      }),
    ),
  )

  it.live("tells a file created on both sides, untracked, and lines only added apart", () =>
    withWorktrees(({ fix, sso }) =>
      Effect.gen(function* () {
        yield* write(fix, {
          "src/config.ts": "export const ttl = 900\n",
          "src/session.ts": `${text(SESSION)}export const a = 1\n`,
        })
        yield* write(sso, {
          "src/config.ts": "export const sso = true\n",
          "src/session.ts": `${text(SESSION)}export const b = 2\n`,
        })
        const clash = clashOf(yield* readingOf(fix, sso))
        const byPath = Object.fromEntries((clash?.files ?? []).map((file) => [file.path, file]))
        assert.strictEqual(byPath["src/config.ts"]?.kind, "addAdd")
        assert.isFalse(byPath["src/config.ts"]?.blocks[0]?.bothAdded)
        assert.strictEqual(byPath["src/session.ts"]?.kind, "content")
        assert.isTrue(byPath["src/session.ts"]?.blocks[0]?.bothAdded)
        // A real clash first.
        assert.strictEqual(clash?.files[0]?.path, "src/config.ts")
      }),
    ),
  )

  it.live("leaves the ignored paths out", () =>
    withWorktrees(({ fix, sso }) =>
      Effect.gen(function* () {
        yield* write(fix, { "CHANGELOG.md": "- fix\n" })
        yield* write(sso, { "CHANGELOG.md": "- sso\n" })
        assert.strictEqual((yield* readingOf(fix, sso))._tag, "Clean")
      }),
    ),
  )

  it.live("tells deleted on one side and changed on the other", () =>
    withWorktrees(({ fix, sso }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs.remove(`${fix}/src/session.ts`)
        yield* write(sso, { "src/session.ts": replaced(1, "  if (!token) {") })
        const clash = clashOf(yield* readingOf(fix, sso))
        assert.deepStrictEqual(
          clash?.files.map((file) => [file.path, file.kind, file.blocks.length]),
          [["src/session.ts", "modifyDelete", 0]],
        )
      }),
    ),
  )

  it.live("leaves the repository intact: index, status, refs, objects, no file more", () =>
    withWorktrees(({ repo, fix, sso }) =>
      Effect.gen(function* () {
        yield* write(fix, { "src/session.ts": replaced(1, "  if (a) {"), "notes.txt": "fix\n" })
        yield* git(fix, ["add", "src/session.ts"])
        yield* write(sso, { "src/session.ts": replaced(1, "  if (b) {"), "notes.txt": "sso\n" })
        // A merge driver the repository names would leave a file: it never runs.
        yield* git(repo, ["config", "merge.evil.driver", "touch evil-ran; exit 0"])
        yield* write(repo, { ".git/info/attributes": "* merge=evil\n" })
        const before = yield* stateOf(repo, [fix, sso])
        clashOf(yield* readingOf(fix, sso))
        clashOf(yield* readingOf(sso, fix))
        assert.deepStrictEqual(yield* stateOf(repo, [fix, sso]), before)
      }),
    ),
  )

  it.live("merges trees with the git of this machine", () =>
    withWorktrees(({ fix }) =>
      Effect.gen(function* () {
        const status = yield* (yield* DryMerges).probe("api", fix)
        assert.strictEqual(status._tag, "On")
      }),
    ),
  )

  it.live("keeps its snapshots in Daive's own store, mode 0700, and forgets them", () =>
    withWorktrees(({ fix, sso, home }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* write(fix, { "new.txt": "new\n" })
        yield* readingOf(fix, sso)
        const store = `${home}/snapshots/radar-api`
        assert.strictEqual(((yield* fs.stat(store)).mode & 0o777).toString(8), "700")
        assert.isAbove(yield* (yield* DryMerges).storeBytes("api"), 0)
        yield* (yield* DryMerges).forget("api")
        assert.isFalse(yield* fs.exists(store))
      }),
    ),
  )
})
