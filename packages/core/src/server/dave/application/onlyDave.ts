import { isDave } from "@daive/sdk/contracts"
import type { ToolCall } from "@daive/sdk/server"
import { Effect } from "effect"

/** The `refuse` of Dave's tools: a session that names one without being Dave gets nothing of it. */
export const onlyDave = ({ session }: ToolCall): Effect.Effect<string | null> =>
  Effect.succeed(isDave(session) ? null : "Only Dave, beside every page of Daive, does this.")
