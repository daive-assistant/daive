import { Context, type Redacted } from "effect"

/**
 * The allow-listed environment of every process the server spawns (`extendEnv: false`): the core's
 * and the plugins'. Never `process.env` wholesale.
 */
export class ChildEnv extends Context.Service<
  ChildEnv,
  {
    readonly base: Readonly<Record<string, string>>
    readonly forClaudeCode: Readonly<Record<string, string>>
    /** `base`, no `GIT_*`, `LC_ALL=C`, `GIT_TERMINAL_PROMPT=0`, forced config. */
    readonly forGit: Readonly<Record<string, string>>
    readonly forScript: (
      extra: Readonly<Record<string, string | Redacted.Redacted<string>>>,
    ) => Readonly<Record<string, string | Redacted.Redacted<string>>>
  }
>()("@daive/sdk/server/ChildEnv") {}
