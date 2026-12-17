import { Context, type Effect, type Scope } from "effect"

/**
 * What a script asked Daive, as the runtime sends it (`src/runtime/index.ts`): the call's name
 * (`core.<name>` or `@operation`) and its arguments, as JSON.
 */
export interface ToolAsk {
  readonly tool: string
  readonly args: unknown
}

/**
 * What a call is answered with, as the runtime reads it: its value, or why not, as an English
 * sentence the script's author reads.
 */
export type ToolAnswer =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string }

/**
 * Where a script's process reaches Daive: one socket per execution, answered by `answer`, open
 * until the scope closes (`adapters/ToolSocket.ts`). A call is held as long as its answer takes
 * (a confirmation, a run to end, Claude's answer): the server never cuts it.
 */
export class ToolServer extends Context.Service<
  ToolServer,
  {
    readonly serve: (
      socketPath: string,
      answer: (ask: ToolAsk) => Effect.Effect<ToolAnswer>,
    ) => Effect.Effect<void, Error, Scope.Scope>
  }
>()("@daive/plugin-scripts/ToolServer") {}
