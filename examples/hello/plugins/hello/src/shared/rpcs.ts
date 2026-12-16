import { Text } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** What the server answers a greeting with: its words, and how many greetings it has given. */
export const Greeting = Schema.Struct({ text: Text, count: Schema.Number })
export type Greeting = typeof Greeting.Type

/** The RPCs of the hello plugin, served on its own socket. */
export class HelloRpcs extends RpcGroup.make(
  Rpc.make("Greet", { payload: { name: Schema.String }, success: Greeting }),
) {}
