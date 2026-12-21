import { Text } from "@daive/sdk/contracts"
import { Context, type Duration, type Effect, Schema } from "effect"

/** Git could not run, or ended with an exit code the caller did not accept. Its text is scrubbed. */
export class GitFailed extends Schema.TaggedError<GitFailed>()("GitFailed", {
  message: Text,
  exitCode: Schema.NullOr(Schema.Number),
}) {}

export interface GitOptions {
  /** Default "20 seconds". */
  readonly timeout?: Duration.Input
  /** Default 4 MiB; beyond: killed, `truncated: true`. */
  readonly maxBytes?: number
  readonly okExitCodes?: ReadonlyArray<number>
  /**
   * Default `true`: `--literal-pathspecs`, a path is never a pattern. `false` for `check-ignore`,
   * which refuses the flag and reads its arguments as paths (each given as `./<path>`, so that none
   * reads as magic).
   */
  readonly literalPathspecs?: boolean
}

/** What one git command gave. */
export interface GitOutput {
  readonly stdout: string
  readonly exitCode: number
  readonly truncated: boolean
}

/**
 * Runs git. The real adapter is the hardened `NodeGit`: no hooks, no fsmonitor, no filter driver
 * of the repository's config, an allow-listed environment, a time and size cap.
 */
export class GitRunner extends Context.Service<
  GitRunner,
  {
    readonly run: (
      cwd: string,
      args: ReadonlyArray<string>,
      options?: GitOptions,
    ) => Effect.Effect<GitOutput, GitFailed>
  }
>()("@daive/core/server/workspaces/GitRunner") {}
