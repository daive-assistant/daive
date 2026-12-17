/// <reference types="node" />

/**
 * `daive:@functions`: what the functions of a generated `daive:<plugin>` module call. It is theirs,
 * not a script's: no plugin's id can be `@functions`, and no editor or message names it.
 */

import type { TargetRef } from "./core.ts"
import { callTool } from "./index.ts"

/**
 * Calls the function `id` of a plugin (`<plugin>.<name>`) on `on` (a reference, a target, or
 * `null` for the run's own), with `input`, and resolves its outputs; rejects when I say no, or
 * with why it failed.
 */
export const callFunction = (
  id: string,
  on: string | TargetRef | null,
  input: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> =>
  callTool("@function", {
    id,
    target: on === null ? null : typeof on === "string" ? on : on.label,
    input,
  }) as Promise<Record<string, unknown>>
