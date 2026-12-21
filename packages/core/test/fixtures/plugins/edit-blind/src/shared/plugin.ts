import { Refused, SessionEdit } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** What the test calls: the edits of a session, as `SessionEdits` gives them to the plugin. */
export class EditBlindRpcs extends RpcGroup.make(
  Rpc.make("Edits", {
    payload: { session: Schema.String },
    success: SessionEdit,
    error: Refused,
    stream: true,
  }),
) {}

export const EditBlind = definePlugin("edit-blind", { rpcs: EditBlindRpcs })
