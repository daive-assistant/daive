import type { LaunchDraft } from "@daive/sdk/contracts"
import type { SessionCall, SessionTool } from "@daive/sdk/server"
import type { Effect, Schema } from "effect"

/**
 * A tool of the core's own (registered `"mine"`), which may carry a launch draft (`core_launch`):
 * its guard then asks with the draft (`PermissionRequest.launch`) rather than a preview, the card's
 * id being the call's (`call.toolUse`, drawn when Claude Code gave none), and its handler runs once
 * my answer launched. A plugin's tool never carries one: the guard reads it on a `"mine"` tool alone.
 */
export interface CoreTool<P extends Schema.Struct.Fields> extends SessionTool<P> {
  /** What the card shows; failing, Claude reads why and nothing is asked. */
  readonly draft?: (
    args: Schema.Struct.Type<P>,
    call: SessionCall,
  ) => Effect.Effect<LaunchDraft, { readonly message: string }>
  /**
   * Launches what `draft` asks without the card, when the person let this session do so; `false`:
   * they are asked. The handler runs next, as after their yes.
   */
  readonly alone?: (
    draft: LaunchDraft,
    call: SessionCall & { readonly toolUse: string },
  ) => Effect.Effect<boolean>
  /** What Claude reads when the card goes without a launch: put aside, or declined with why. */
  readonly unlaunched?: {
    readonly parked: string
    readonly declined: (reason: string) => string
  }
}
