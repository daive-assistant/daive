import {
  DEFAULT_WORKTREE_RECIPE,
  ME_GRANT,
  Refused,
  ranCommandOf,
  type Workspace,
  type WorkspaceGit,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { BY_ME, Workspaces } from "../../../src/server/workspaces/index.ts"
import { ClaudeCodeCalls, coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { conversation, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { commit, git, makeRepo, write } from "../workspaces/repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/**
 * The workspaces RPCs over WebSocket, the real app on an ephemeral port. Its home is `<root>/home`;
 * the person's home folder (`ChildEnv`) is `<root>/home/user-home`, where the repository `api` is.
 */
const withApp = <A, E, R>(test: (userHome: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-ws-rpc-" }))
    const userHome = `${root}/home/user-home`
    yield* fs.makeDirectory(`${userHome}/notes`, { recursive: true })
    yield* makeRepo(userHome, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* test(userHome).pipe(Effect.provide(TestApp({ home: `${root}/home` })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The fields a refusal names, for a form; none when it is no refusal. */
const fieldsOf = (error: { readonly _tag: string }) =>
  error instanceof Refused ? (error.issues ?? []).map((issue) => issue.at) : []

const named = (id: string) => (all: ReadonlyArray<Workspace>) => all.some((one) => one.id === id)

describe("workspaces over WebSocket", () => {
  it.live("browses folders from the person's home folder, repositories marked", () =>
    withApp((userHome) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const listing = yield* client.ListFolders({ path: null })
        assert.strictEqual(listing.path, userHome)
        assert.deepStrictEqual(listing.folders, [
          { name: "api", isRepository: true },
          { name: "notes", isRepository: false },
          { name: "remotes", isRepository: false },
        ])
        const api = yield* client.ListFolders({ path: "~/api" })
        assert.isTrue(api.isRepository)
        assert.strictEqual(api.parent, userHome)
        const relative = yield* Effect.flip(client.ListFolders({ path: "api" }))
        assert.strictEqual(keyOf(relative), "core.workspaces.pathRelative")
      }),
    ),
  )

  it.live("adds a repository and a plain folder, refuses what cannot be one", () =>
    withApp((userHome) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const api = yield* client.AddWorkspace({ path: "~/api" })
        assert.deepInclude(api, {
          id: "api",
          name: "api",
          path: `${userHome}/api`,
          kind: "git",
          remote: `${userHome}/remotes/api.git`,
          defaultBranch: "main",
          available: true,
          worktrees: { root: ".claude/worktrees", branch: "{name}" },
        })
        const notes = yield* client.AddWorkspace({ path: `${userHome}/notes`, name: "My notes" })
        assert.deepInclude(notes, { id: "my-notes", kind: "folder", remote: null })

        const listed = yield* first(client.WatchWorkspaces(), named("my-notes"))
        assert.deepStrictEqual(
          listed.map((one) => one.id),
          ["api", "my-notes"],
        )

        const again = yield* Effect.flip(client.AddWorkspace({ path: `${userHome}/api/` }))
        assert.strictEqual(keyOf(again), "core.workspaces.alreadyAdded")
        assert.deepStrictEqual(fieldsOf(again), ["path"])
        const missing = yield* Effect.flip(client.AddWorkspace({ path: `${userHome}/nope` }))
        assert.strictEqual(keyOf(missing), "core.workspaces.pathMissing")
        yield* write(userHome, { "file.txt": "x" })
        const file = yield* Effect.flip(client.AddWorkspace({ path: `${userHome}/file.txt` }))
        assert.strictEqual(keyOf(file), "core.workspaces.notFolder")
      }),
    ),
  )

  it.live("sees a folder renamed, and brought back, within a few seconds", () =>
    withApp((userHome) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const fs = yield* FileSystem.FileSystem
        yield* client.AddWorkspace({ path: "~/api" })
        const availability = (available: boolean) =>
          first(client.WatchWorkspaces(), (all) =>
            all.some((one) => one.id === "api" && one.available === available),
          ).pipe(Effect.timeout("6 seconds"))
        yield* fs.rename(`${userHome}/api`, `${userHome}/api-moved`)
        yield* availability(false)
        yield* fs.rename(`${userHome}/api-moved`, `${userHome}/api`)
        yield* availability(true)
      }),
    ),
  )

  it.live("renames, sets the worktree policy, refuses a policy that cannot work", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* client.AddWorkspace({ path: "~/api" })
        const renamed = yield* client.UpdateWorkspace({
          id: "api",
          name: "API",
          worktrees: { root: "../trees", branch: "feat/{name|lower}" },
        })
        assert.deepInclude(renamed, {
          id: "api",
          name: "API",
          worktrees: { root: "../trees", branch: "feat/{name|lower}" },
        })
        const refused = yield* Effect.flip(
          client.UpdateWorkspace({ id: "api", worktrees: { root: "", branch: "fixed" } }),
        )
        assert.strictEqual(keyOf(refused), "core.workspaces.policyRefused")
        assert.deepStrictEqual(fieldsOf(refused), ["worktrees.root", "worktrees.branch"])
        const unknown = yield* Effect.flip(client.UpdateWorkspace({ id: "nope", name: "x" }))
        assert.strictEqual(keyOf(unknown), "core.workspaces.unknown")
      }),
    ),
  )

  it.live(
    "reads the recipe from the main checkout, saves my switches, and the next worktree follows",
    () =>
      withApp((userHome) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const fs = yield* FileSystem.FileSystem
          yield* commit(`${userHome}/api`, { ".gitignore": "node_modules/\n.env.local\n" }).pipe(
            Effect.provide(WorkspacePortsAt(`${userHome}/..`)),
          )
          yield* write(userHome, {
            "api/.env.local": "API_KEY=mine\n",
            "api/node_modules/left-pad/index.js": "export default 1\n",
          })
          const api = yield* client.AddWorkspace({ path: "~/api" })
          assert.deepStrictEqual(api.recipe, DEFAULT_WORKTREE_RECIPE)

          const read = yield* client.PreviewWorktreeRecipe({ id: "api" })
          assert.deepStrictEqual(
            read.groups.map((group) => [group.name, group.files, group.folders]),
            [
              [".env.local", 1, 0],
              ["node_modules", 0, 1],
            ],
          )

          // Off: saved with the workspace, seen on the stream the pages watch.
          const recipe = {
            ...DEFAULT_WORKTREE_RECIPE,
            choices: [{ name: "node_modules", take: false }],
          }
          const saved = yield* client.UpdateWorkspace({ id: "api", recipe })
          assert.deepStrictEqual(saved.recipe, recipe)
          const watched = yield* first(client.WatchWorkspaces(), (all) =>
            all.some((one) => one.id === "api" && one.recipe.choices.length === 1),
          )
          assert.deepStrictEqual(watched.find((one) => one.id === "api")?.recipe, recipe)

          const placed = yield* (yield* Workspaces).place(
            "api",
            { _tag: "Isolated", name: "next", branch: "next", base: null },
            BY_ME,
          )
          assert.isFalse(yield* fs.exists(`${placed.path}/node_modules`))
          assert.strictEqual(
            yield* fs.readFileString(`${placed.path}/.env.local`),
            "API_KEY=mine\n",
          )
        }),
      ),
  )

  it.live(
    "refuses a recipe that does not fit, naming its fields, and previews no plain folder",
    () =>
      withApp((userHome) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* client.AddWorkspace({ path: "~/api" })
          yield* client.AddWorkspace({ path: `${userHome}/notes` })
          const refused = yield* Effect.flip(
            client.UpdateWorkspace({
              id: "api",
              recipe: {
                ...DEFAULT_WORKTREE_RECIPE,
                env: [{ name: "DAIVE_PORT", value: "1" }],
                setup: { command: "a\nb", timeoutMinutes: 5 },
              },
            }),
          )
          assert.strictEqual(keyOf(refused), "core.workspaces.recipeRefused")
          assert.deepStrictEqual(fieldsOf(refused), ["recipe.env.0.name", "recipe.setup.command"])
          const folder = yield* Effect.flip(client.PreviewWorktreeRecipe({ id: "notes" }))
          assert.strictEqual(keyOf(folder), "core.workspaces.notGit")
          const unknown = yield* Effect.flip(client.PreviewWorktreeRecipe({ id: "nope" }))
          assert.strictEqual(keyOf(unknown), "core.workspaces.unknown")
        }),
      ),
  )

  it.live("saves the radar's policy, trimmed, refuses what does not fit, and keeps it", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const api = yield* client.AddWorkspace({ path: "~/api" })
        assert.deepStrictEqual(api.radar, { watch: true, ignore: [] })
        const radar = { watch: false, ignore: ["  docs/**  ", "", "!**/CHANGELOG.md"] }
        const saved = yield* client.UpdateWorkspace({ id: "api", radar })
        assert.deepStrictEqual(saved.radar, {
          watch: false,
          ignore: ["docs/**", "!**/CHANGELOG.md"],
        })
        const watched = yield* first(client.WatchWorkspaces(), (all) =>
          all.some((one) => one.id === "api" && !one.radar.watch),
        )
        assert.deepStrictEqual(watched.find((one) => one.id === "api")?.radar, saved.radar)
        // Another field alone leaves the policy as it was.
        const renamed = yield* client.UpdateWorkspace({ id: "api", name: "Api" })
        assert.deepStrictEqual(renamed.radar, saved.radar)
        const refused = yield* Effect.flip(
          client.UpdateWorkspace({
            id: "api",
            radar: { watch: true, ignore: ["ok", "x".repeat(201)] },
          }),
        )
        assert.strictEqual(keyOf(refused), "core.workspaces.radarRefused")
        assert.deepStrictEqual(fieldsOf(refused), ["radar.ignore.1"])
      }),
    ),
  )

  it.live("watches the git of a workspace, then removes a worktree once nothing is lost", () =>
    withApp((userHome) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* client.AddWorkspace({ path: "~/api" })
        const placed = yield* (yield* Workspaces).place(
          "api",
          {
            _tag: "Isolated",
            name: "abc-7",
            branch: "abc-7",
            base: null,
          },
          BY_ME,
        )
        assert.strictEqual(placed.path, `${userHome}/api/.claude/worktrees/abc-7`)

        const state = yield* first(
          client.WatchWorkspaceGit({ id: "api" }),
          (state: WorkspaceGit) => state.worktrees.length === 1,
        )
        assert.strictEqual(state.status?.branch, "main")
        assert.isNull(state.failure)
        assert.deepInclude(state.worktrees[0], { branch: "abc-7", owned: true, dirty: 0 })

        // Unpushed work: refused, with the count; once on origin, removed with its branch.
        const ports = WorkspacePortsAt(`${userHome}/..`)
        yield* commit(placed.path, { "work.ts": "1\n" }).pipe(Effect.provide(ports))
        const unpushed = yield* Effect.flip(
          client.RemoveWorktree({ workspace: "api", branch: "abc-7", path: placed.path }),
        )
        assert.strictEqual(keyOf(unpushed), "core.workspaces.removal.unpushed")
        const otherBranch = yield* Effect.flip(
          client.RemoveWorktree({ workspace: "api", branch: "abc-8", path: placed.path }),
        )
        assert.strictEqual(keyOf(otherBranch), "core.workspaces.removal.notFound")

        yield* git(placed.path, ["push", "--quiet", "origin", "abc-7"]).pipe(Effect.provide(ports))
        yield* client.RemoveWorktree({ workspace: "api", branch: "abc-7", path: placed.path })
        yield* first(
          client.WatchWorkspaceGit({ id: "api" }),
          (state) => state.worktrees.length === 0,
        )
        const fs = yield* FileSystem.FileSystem
        assert.isFalse(yield* fs.exists(placed.path))
      }),
    ),
  )

  it.live("forces the removal of a worktree with work, and prunes a gone one", () =>
    withApp((userHome) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* client.AddWorkspace({ path: "~/api" })
        const workspaces = yield* Workspaces
        const placed = yield* workspaces.place(
          "api",
          {
            _tag: "Isolated",
            name: "abc-9",
            branch: "abc-9",
            base: null,
          },
          BY_ME,
        )
        const gone = yield* workspaces.place(
          "api",
          {
            _tag: "Isolated",
            name: "abc-10",
            branch: "abc-10",
            base: null,
          },
          BY_ME,
        )
        const ports = WorkspacePortsAt(`${userHome}/..`)
        yield* commit(placed.path, { "work.ts": "1\n" }).pipe(Effect.provide(ports))
        yield* client.RemoveWorktree({
          workspace: "api",
          branch: "abc-9",
          path: placed.path,
          force: true,
        })
        const fs = yield* FileSystem.FileSystem
        assert.isFalse(yield* fs.exists(placed.path))

        yield* fs.remove(gone.path, { recursive: true })
        yield* first(client.WatchWorkspaceGit({ id: "api" }), (state) =>
          state.worktrees.some((it) => it.prunable),
        )
        assert.strictEqual(yield* client.PruneWorktrees({ workspace: "api" }), 1)
        yield* first(
          client.WatchWorkspaceGit({ id: "api" }),
          (state) => state.worktrees.length === 0,
        )
      }),
    ),
  )

  it.live("forgets a workspace without touching its folder; a session can open in it", () =>
    withApp((userHome) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* client.AddWorkspace({ path: "~/api" })
        const session = yield* client.CreateSession({ workspace: "api", title: "In api" })
        assert.strictEqual(session.cwd, `${userHome}/api`)
        assert.strictEqual(session.workspace, "api")

        yield* client.RemoveWorkspace({ id: "api" })
        yield* first(client.WatchWorkspaces(), (all) => !named("api")(all))
        const fs = yield* FileSystem.FileSystem
        assert.isTrue(yield* fs.exists(`${userHome}/api/README.md`))
        const gone = yield* Effect.flip(client.WatchWorkspaceGit({ id: "api" }).pipe(first))
        assert.strictEqual(keyOf(gone), "core.workspaces.unknown")
      }),
    ),
  )

  it.live(
    "gives a worktree it prepares ports of its own, its processes the variables, and tells Claude",
    () =>
      withApp(() =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* client.AddWorkspace({ path: "~/api" })
          yield* client.UpdateWorkspace({
            id: "api",
            recipe: { ...DEFAULT_WORKTREE_RECIPE, env: [{ name: "PORT", value: "{port+1}" }] },
          })
          const workspaces = yield* Workspaces
          const isolated = (name: string) =>
            workspaces.place("api", { _tag: "Isolated", name, branch: name, base: null }, BY_ME)
          // Two at once: never the same ports.
          const [placed, other] = yield* Effect.all([isolated("abc-8"), isolated("abc-9")], {
            concurrency: 2,
          })
          const git = yield* workspaces.git("api")
          const portsOf = (path: string) =>
            git.worktrees.find((one) => one.path === path)?.prepared?.ports ?? null
          const ports = portsOf(placed.path)
          const others = portsOf(other.path)
          assert.strictEqual(ports?.count, 5)
          assert.isAtLeast(ports?.first ?? 0, 5100)
          assert.isAtMost((ports?.first ?? 0) + 4, 5199)
          assert.notStrictEqual(ports?.first, others?.first)

          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: placed.path,
            workspace: "api",
            worktree: { path: placed.path, branch: "abc-8", owned: true },
          })
          yield* client.SendToSession({ id, text: "hi" })
          yield* conversation(client.WatchSession({ id }))
          const opened = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
          const base = ports?.first ?? 0
          assert.deepStrictEqual(opened?.env, {
            PORT: String(base + 1),
            DAIVE_WORKTREE: "abc-8",
            DAIVE_PORT: String(base),
            DAIVE_PORTS: [0, 1, 2, 3, 4].map((n) => base + n).join(","),
          })
          assert.include(
            opened?.instructions ?? "",
            `Ports ${base} to ${base + 4} are reserved for it`,
          )

          // My own commands there get them too.
          yield* client.RunCommand({ id, command: "echo $DAIVE_PORT $PORT" })
          const ran = yield* first(
            client.WatchSession({ id }),
            ({ event }) => event._tag === "UserMessage" && ranCommandOf(event.text) !== null,
          )
          assert.strictEqual(
            ran.event._tag === "UserMessage" ? ranCommandOf(ran.event.text)?.stdout : null,
            `${base} ${base + 1}\n`,
          )
        }),
      ),
  )
  it.live("opens the session of a worktree whose setup failed, and tells Claude so", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* client.AddWorkspace({ path: "~/api" })
        const command = "echo hello && exit 3"
        const saved = yield* client.UpdateWorkspace({
          id: "api",
          recipe: { ...DEFAULT_WORKTREE_RECIPE, setup: { command, timeoutMinutes: 10 } },
        })
        assert.deepStrictEqual(saved.recipe.setup, { command, timeoutMinutes: 10 })
        const printed: Array<string> = []
        const placed = yield* (yield* Workspaces).place(
          "api",
          { _tag: "Isolated", name: "abc-3", branch: "abc-3", base: null },
          { ...BY_ME, print: (chunk) => Effect.sync(() => void printed.push(chunk)) },
        )
        assert.strictEqual(printed.join(""), "hello\n")
        const row = (yield* (yield* Workspaces).git("api")).worktrees.find(
          (one) => one.path === placed.path,
        )
        assert.deepInclude(row?.prepared?.setup, { state: "failed", exitCode: 3 })

        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: placed.path,
          workspace: "api",
          worktree: { path: placed.path, branch: "abc-3", owned: true },
        })
        yield* client.SendToSession({ id, text: "hi" })
        yield* conversation(client.WatchSession({ id }))
        const opened = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
        assert.strictEqual(opened?.env?.DAIVE_PORT, String(row?.prepared?.ports?.first))
        assert.include(
          opened?.instructions ?? "",
          `The setup command \`${command}\` failed with exit code 3.`,
        )
      }),
    ),
  )
})
