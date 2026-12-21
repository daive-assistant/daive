import { Clock, Context, Effect, Layer, Schema } from "effect"
import { Home } from "../../platform/index.ts"

export const CHECK_APPROVALS_FILE = "check-approvals.json"
export const CHECK_APPROVALS_VERSION = 1

/** `check-approvals.json`: by workspace, each command I approved there and when. */
export const CheckApprovalsFile = Schema.Struct({
  version: Schema.Literal(CHECK_APPROVALS_VERSION),
  workspaces: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Number)),
})
export type CheckApprovalsFile = typeof CheckApprovalsFile.Type

export const CHECK_APPROVALS_SPEC = {
  schema: CheckApprovalsFile,
  version: CHECK_APPROVALS_VERSION,
  empty: { version: CHECK_APPROVALS_VERSION, workspaces: {} } as CheckApprovalsFile,
  mode: 0o600,
} as const

/** Whether every command of `commands` is approved in `workspace` by `file`. Pure. */
export const allApproved = (
  file: CheckApprovalsFile,
  workspace: string,
  commands: ReadonlyArray<string>,
): boolean => {
  const approved = Object.hasOwn(file.workspaces, workspace) ? file.workspaces[workspace] : {}
  return commands.every((command) => approved !== undefined && Object.hasOwn(approved, command))
}

/** `file` with `commands` approved in `workspace` at `at`. Pure. */
export const withApproved = (
  file: CheckApprovalsFile,
  workspace: string,
  commands: ReadonlyArray<string>,
  at: number,
): CheckApprovalsFile => {
  const before = Object.hasOwn(file.workspaces, workspace) ? file.workspaces[workspace] : {}
  const added = Object.fromEntries(commands.map((command) => [command, at]))
  return {
    version: CHECK_APPROVALS_VERSION,
    workspaces: { ...file.workspaces, [workspace]: { ...before, ...added } },
  }
}

/**
 * The check commands I approved, by workspace, in `check-approvals.json` of the home (`0600`):
 * what a run nobody launched by hand (a rule alone, a plugin's trigger) may run without asking me.
 * What I approve is the command in that workspace, never the code it runs. Three gestures of mine
 * write it, through the launcher alone: my launch, my yes on the card of its checks, my yes to a
 * rule that starts alone on that very action. No RPC nor plugin's facade reaches it.
 *
 * A file a newer Daive wrote is never overwritten, and approves nothing.
 */
export class CheckApprovals extends Context.Service<
  CheckApprovals,
  {
    /** Whether every command of `commands` is approved in the workspace `workspace`. */
    readonly approved: (
      workspace: string,
      commands: ReadonlyArray<string>,
    ) => Effect.Effect<boolean>
    /** Approves `commands` in the workspace `workspace`, now. */
    readonly approve: (workspace: string, commands: ReadonlyArray<string>) => Effect.Effect<void>
  }
>()("@daive/core/server/runs/CheckApprovals") {
  static readonly layer = Layer.effect(
    CheckApprovals,
    Effect.gen(function* () {
      const home = yield* Home
      // Opened at its first use, so that a seed may write it before.
      const opened = yield* Effect.cached(
        home.file(CHECK_APPROVALS_FILE, CHECK_APPROVALS_SPEC).pipe(
          Effect.tapError((tooNew) =>
            Effect.logWarning(
              `The check approvals were written by a newer Daive (${tooNew.path}): no check runs without asking.`,
            ),
          ),
          Effect.option,
          Effect.map((file) => (file._tag === "Some" ? file.value : null)),
        ),
      )

      return CheckApprovals.of({
        approved: Effect.fn("runs.CheckApprovals.approved")(function* (
          workspace: string,
          commands: ReadonlyArray<string>,
        ) {
          const held = yield* opened
          if (held === null) return false
          return allApproved(yield* held.read, workspace, commands)
        }),
        approve: Effect.fn("runs.CheckApprovals.approve")(function* (
          workspace: string,
          commands: ReadonlyArray<string>,
        ) {
          const held = yield* opened
          if (held === null || commands.length === 0) return
          const at = yield* Clock.currentTimeMillis
          yield* held.update((current) => withApproved(current, workspace, commands, at))
        }),
      })
    }),
  )
}
