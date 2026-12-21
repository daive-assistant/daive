import { Context, type Duration, type Effect, type Redacted, type Scope, type Stream } from "effect"
import type { Refused } from "../contracts/index.ts"

/**
 * A long process of a plugin, supervised by the core (an editor served in a frame, an
 * application's preview): started in its own process group, ready once it answers a `GET` on its
 * Unix socket, and stopped with its whole group (SIGTERM, then SIGKILL after 3 seconds) when the
 * plugin stops it, when the scope it was started in closes, when the plugin is reloaded or Daive
 * stops cleanly, and on its own once nobody uses it (`idle`).
 *
 * Daive keeps a file of each process it runs, in the plugin's data: a Daive that died at once
 * leaves its processes behind, and the next one stops the group of each whose server is dead and
 * whose socket still answers.
 *
 * It is the person's program, run with their rights: never an OS sandbox.
 */
export class ServedProcess extends Context.Service<
  ServedProcess,
  {
    /**
     * Starts `options.command` and waits until `options.health` answers on `options.socket`.
     * Refused when it cannot be started, when it ends before it answers, or when it does not
     * answer within `options.ready`: the refusal tells the end of what it wrote, scrubbed. It runs
     * until the scope closes (or the plugin's, whichever comes first), or until it stops.
     */
    readonly start: (
      options: ServedProcessOptions,
    ) => Effect.Effect<RunningProcess, Refused, Scope.Scope>
  }
>()("@daive/sdk/server/ServedProcess") {}

/** When a process nobody uses stops on its own. */
export interface ServedIdle {
  /** How many are connected to it, now and at every change (`OpenLoopbackGate.connections`). */
  readonly open: Stream.Stream<number>
  /** Whether it is busy, now and at every change (a terminal running a command). */
  readonly busy: Stream.Stream<boolean>
  /** How long it stays up with nobody connected and nothing busy (`"10 minutes"`). */
  readonly after: Duration.Input
  /** How long it stays up with nobody connected, busy or not (`"3 hours"`). */
  readonly busyAtMost: Duration.Input
}

export interface ServedProcessOptions {
  /**
   * What it is, in the plugin's words (`"code-server"`): the name of its line in the file of the
   * processes Daive runs, and of the sentences that tell it.
   */
  readonly name: string
  /** The program, found on the child's `PATH` or named by its absolute path. */
  readonly command: string
  readonly args: ReadonlyArray<string>
  /**
   * Its whole environment, built by `ChildEnv` (`base`, or `forScript` with what the plugin names):
   * nothing of the server's is added. A secret is refused: a served process gets none.
   */
  readonly env: Readonly<Record<string, string | Redacted.Redacted<string>>>
  /** Its working folder; the server's when there is none. */
  readonly cwd?: string | undefined
  /** The Unix socket it listens on, where its health is asked. */
  readonly socket: string
  /** The path of the `GET` that answers once it is ready (`/healthz`). */
  readonly health: string
  /** How long it may take to answer its health; 60 seconds when there is none. */
  readonly ready?: Duration.Input | undefined
  /** When it stops on its own; never when there is none. */
  readonly idle?: ServedIdle | undefined
}

/** Why a process ended. */
export type ServedEnd =
  /** Stopped by `stop`, or with the scope it was started in. */
  | { readonly _tag: "Stopped" }
  /** Stopped by Daive, nobody having used it for long enough (`ServedIdle`). */
  | { readonly _tag: "Idle" }
  /** Ended by itself: with its code, or killed by a signal Daive did not send. */
  | {
      readonly _tag: "Exited"
      readonly code: number | null
      readonly signal: string | null
    }

/** A process that answered its health. */
export interface RunningProcess {
  /** Its id, which is also its group's. */
  readonly pid: number
  /** The end of what it wrote on its outputs (the last 4,000 characters), scrubbed of secrets. */
  readonly output: Effect.Effect<string>
  /** Stops it with its whole group: SIGTERM, then SIGKILL after 3 seconds. Done once it is gone. */
  readonly stop: Effect.Effect<void>
  /** Waits until it ended, and says why. */
  readonly ended: Effect.Effect<ServedEnd>
}

/** The longest end of its output a process keeps, in characters. */
export const SERVED_OUTPUT_TAIL = 4_000
