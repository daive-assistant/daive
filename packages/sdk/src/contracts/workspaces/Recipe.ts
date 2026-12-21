import { Schema } from "effect"
import { Text } from "../values/Text.ts"

/** The last part of a path, as git lists it: `node_modules`, `.env.local`. */
export const RecipeName = Schema.String.check(
  Schema.isPattern(/^[^/\n]{1,255}$/),
  Schema.makeFilter((name: string) => !name.includes("\0") || "a name holds no NUL"),
)
export type RecipeName = typeof RecipeName.Type

/** A variable a worktree's processes get: `PORT={port}`. */
export const RecipeEnvVar = Schema.Struct({
  name: Schema.String.check(Schema.isPattern(/^[A-Z_][A-Z0-9_]{0,63}$/)),
  /** `{port}`, `{port+N}` (N < ports), `{name}` (the worktree's folder); one line, 200 characters. */
  value: Schema.String,
})
export type RecipeEnvVar = typeof RecipeEnvVar.Type

/** How a workspace's new worktrees are prepared: per machine, beside `WorktreePolicy`. */
export const WorktreeRecipe = Schema.Struct({
  /** Only where I disagree with `takenByDefault`. */
  choices: Schema.Array(Schema.Struct({ name: RecipeName, take: Schema.Boolean })),
  ports: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10 })),
  env: Schema.Array(RecipeEnvVar),
  /** One line, at most 500 characters, run by my shell in the worktree. */
  setup: Schema.NullOr(
    Schema.Struct({
      command: Schema.String,
      timeoutMinutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 60 })),
    }),
  ),
})
export type WorktreeRecipe = typeof WorktreeRecipe.Type

export const DEFAULT_WORKTREE_RECIPE: WorktreeRecipe = {
  choices: [],
  ports: 5,
  env: [],
  setup: null,
}

/** `.env`, `.env.*` (`.env.local`, `.env.test`). */
const isEnvName = (name: string) => name === ".env" || name.startsWith(".env.")

/**
 * What a new worktree gets without my saying so: `.env`, `.env.*`, `.envrc` and `node_modules`.
 * Nothing else: a `.venv` cloned keeps the original's paths.
 */
export const takenByDefault = (name: string): boolean =>
  isEnvName(name) || name === ".envrc" || name === "node_modules"

const SECRET_SUFFIXES = [".pem", ".key", ".p12"]

/**
 * A file that may hold a secret, or a right given to a tool: it goes only into a worktree that is
 * mine. `settings.local.json` carries the permissions given to Claude Code.
 */
export const isSecretName = (name: string): boolean =>
  isEnvName(name) ||
  name === ".envrc" ||
  name === ".npmrc" ||
  name === ".netrc" ||
  name === "settings.local.json" ||
  name.startsWith("credentials") ||
  name.startsWith("secrets") ||
  SECRET_SUFFIXES.some((suffix) => name.endsWith(suffix))

/** Pure, read by the server and by the page: does a new worktree get what is named `name`? */
export const takes = (recipe: WorktreeRecipe, name: string): boolean =>
  recipe.choices.find((choice) => choice.name === name)?.take ?? takenByDefault(name)

/** What Daive did to a worktree it made. Kept on its record. */
export const Prepared = Schema.Struct({
  state: Schema.Literals(["preparing", "ready", "interrupted"]),
  startedAt: Schema.Number,
  endedAt: Schema.NullOr(Schema.Number),
  /** With what the copy weighed when Daive left it: changed since, the worktree is not removed. */
  copied: Schema.Array(
    Schema.Struct({ path: Schema.String, size: Schema.Number, mtimeMs: Schema.Number }),
  ),
  /** At most 100, like `skipped`. */
  cloned: Schema.Array(Schema.String),
  skipped: Schema.Array(Schema.Struct({ path: Schema.String, why: Text })),
  /** Paths beyond these. */
  more: Schema.Int,
  /** Secrets (or setup) left out because the branch was not mine: my own launch adds them. */
  heldBack: Schema.Boolean,
  /** The lockfile that differs from the one the dependencies were cloned with. */
  staleLockfile: Schema.NullOr(Schema.String),
  ports: Schema.NullOr(Schema.Struct({ first: Schema.Int, count: Schema.Int })),
  setup: Schema.NullOr(
    Schema.Struct({
      command: Schema.String,
      state: Schema.Literals(["running", "done", "failed", "notRun"]),
      exitCode: Schema.NullOr(Schema.Int),
      durationMs: Schema.NullOr(Schema.Number),
      why: Schema.NullOr(Text),
    }),
  ),
  /** The run whose log holds the lines. */
  run: Schema.NullOr(Schema.String),
})
export type Prepared = typeof Prepared.Type
