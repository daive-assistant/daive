import { join, relative } from "node:path"
import { ChildEnv } from "@daive/sdk/server"
import { Effect, FileSystem, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { ChildEnvFromProcess } from "./ChildEnv.ts"
import { isWithin, realPathOf } from "./paths.ts"

/**
 * What the real app checks of its state root (the home it is about to open) before it makes
 * anything there. A project keeps its state in its own folder (`<project>/.daive`), and a project
 * is most often a git repository: the state holds the vault, the approvals and everything Daive
 * keeps, none of which may be committed. And a home a sandbox seeded holds a made-up world, which
 * the real app, with the real Claude Code, must never take for the person's.
 *
 * Functions only: the root of the real app calls `checkStateRoot`, once it knows its project and
 * its home, before it makes or composes anything.
 */

/** A state root the real app will not open, and why. Said to whoever started it. */
export class StateRootRefused extends Schema.TaggedError<StateRootRefused>()("StateRootRefused", {
  state: Schema.String,
  reason: Schema.String,
}) {
  override get message() {
    return `Daive will not keep its state in ${this.state}: ${this.reason}`
  }
}

/**
 * The file a sandbox leaves in its home, which says the home is a sandbox's: what it was seeded
 * with. The sandbox writes it under this name, which `composition.ts` hands it, so that the two
 * cannot drift apart.
 */
export const SANDBOX_MARKER_FILE = "sandbox.json"

/** What is known of a state root and of git, for a project. */
export interface StateInGit {
  /** The state root is the project's folder or lies inside it. */
  readonly inside: boolean
  /** The project's folder is in a git work tree. */
  readonly workTree: boolean
  /** Whether git ignores the state root; `null` when git did not say. */
  readonly ignored: boolean | null
}

const WAY_OUT =
  "Add it to the project's .gitignore (`.daive/`), or give Daive a home outside the project (--home, DAIVE_HOME)."

/**
 * Why a state root may not be opened, `null` when it may: it lies inside the project, git follows
 * the project, and git does not ignore it. A state root elsewhere is never judged: a person whose
 * home folder is a git work tree still starts on a home there. Pure.
 */
export const committedRefusal = (project: string, facts: StateInGit): string | null => {
  if (!facts.inside || !facts.workTree || facts.ignored === true) return null
  return facts.ignored === null
    ? `it lies inside the project ${project}, which git follows, and git did not say whether it ignores it. ${WAY_OUT}`
    : `it lies inside the project ${project}, which git follows, and git does not ignore it: the vault and everything Daive keeps would be committed. ${WAY_OUT}`
}

/** How long git has to answer. */
const GIT_WITHIN = "20 seconds"

/**
 * Runs git in `cwd` as the server may (`ChildEnv.forGit`, never its own environment, no hook):
 * its exit code and what it wrote, `null` when it could not run or did not answer in time. The two
 * commands asked here read the index and the ignore files only, never a file of the work tree.
 */
const git = (cwd: string, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const childEnv = yield* ChildEnv
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make("git", ["--no-pager", "--no-optional-locks", ...args], {
        cwd,
        env: childEnv.forGit,
        extendEnv: false,
        stdin: "ignore",
        stderr: "ignore",
      }),
    )
    const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString)
    const code = Number(yield* handle.exitCode)
    yield* Effect.annotateCurrentSpan("exitCode", code)
    return { code, output }
  }).pipe(
    Effect.scoped,
    Effect.timeoutOption(GIT_WITHIN),
    Effect.map((answered) => (answered._tag === "Some" ? answered.value : null)),
    Effect.orElseSucceed(() => null),
    Effect.withSpan("platform.StateRoot.git"),
  )

/** What git says of `state` for the project `project` (both real paths). */
export const stateInGit: (
  project: string,
  state: string,
) => Effect.Effect<
  StateInGit,
  never,
  ChildEnv | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> = Effect.fn("platform.StateRoot.stateInGit")(function* (project: string, state: string) {
  const inside = isWithin(state, project)
  if (!inside) return { inside, workTree: false, ignored: null }
  const fs = yield* FileSystem.FileSystem
  // A project whose folder is not there holds nothing git follows; git is not asked from nowhere.
  if (!(yield* Effect.orElseSucceed(fs.exists(project), () => false))) {
    return { inside, workTree: false, ignored: null }
  }
  // No git, or no repository around the project: nothing would commit the state.
  const within = yield* git(project, ["rev-parse", "--is-inside-work-tree"])
  if (within === null || within.code !== 0 || within.output.trim() !== "true") {
    return { inside, workTree: false, ignored: null }
  }
  // As a folder, which it is even before it exists: a pattern such as `.daive/` names folders only.
  const path = `${relative(project, state) || "."}/`
  const ignored = yield* git(project, ["check-ignore", "--quiet", "--", path])
  return {
    inside,
    workTree: true,
    ignored:
      ignored === null || (ignored.code !== 0 && ignored.code !== 1) ? null : ignored.code === 0,
  }
})

/**
 * Refuses the state root `state` when it lies inside the project `project`, the project is in a
 * git work tree, and git does not ignore the state root. Both are judged by their real paths.
 */
export const checkStateIgnored: (
  project: string,
  state: string,
) => Effect.Effect<
  void,
  StateRootRefused,
  ChildEnv | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> = Effect.fn("platform.StateRoot.checkStateIgnored")(function* (project: string, state: string) {
  const realProject = yield* realPathOf(project)
  const facts = yield* stateInGit(realProject, yield* realPathOf(state))
  const reason = committedRefusal(realProject, facts)
  if (reason !== null) return yield* new StateRootRefused({ state, reason })
})

/**
 * Refuses the state root `state` when it holds a sandbox's own file: a home a sandbox seeded is
 * never the real app's.
 */
export const checkNotSandboxHome: (
  state: string,
) => Effect.Effect<void, StateRootRefused, FileSystem.FileSystem> = Effect.fn(
  "platform.StateRoot.checkNotSandboxHome",
)(function* (state: string) {
  const fs = yield* FileSystem.FileSystem
  const seeded = yield* Effect.orElseSucceed(
    fs.exists(join(state, SANDBOX_MARKER_FILE)),
    () => false,
  )
  if (seeded) {
    return yield* new StateRootRefused({
      state,
      reason: `it holds ${SANDBOX_MARKER_FILE}: it is the home of a sandbox, with a made-up world. Give Daive a home of its own (--home, DAIVE_HOME).`,
    })
  }
})

/**
 * What the real entry point checks of its state root, before anything is made there and before
 * the real adapters are composed: it is not a sandbox's home, and git would not commit it. Git is
 * asked with the environment the real app gives its children, built for a home that does not
 * exist yet.
 */
export const checkStateRoot: (
  project: string,
  state: string,
) => Effect.Effect<
  void,
  StateRootRefused,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> = Effect.fn("platform.StateRoot.checkStateRoot")(function* (project: string, state: string) {
  yield* checkNotSandboxHome(state)
  yield* checkStateIgnored(project, state).pipe(Effect.provide(ChildEnvFromProcess))
})
