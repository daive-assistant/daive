import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { EntityRef } from "../store/Entity.ts"
import { Refused } from "../values/Refused.ts"
import { Text } from "../values/Text.ts"
import { CueArg } from "./cueArgs.ts"
import { SandboxFault, SandboxFaultInput, SandboxFaultKey } from "./Faults.ts"

/** Where the sandbox serves `SandboxRpcs`: never in production, not part of `CoreRpcs`. */
export const SANDBOX_RPC_PATH = "/rpc/sandbox"

/** A seed a sandbox can start from (`daive sandbox --seed <name>`): a base, or a seed of its own. */
export const SeedInfo = Schema.Struct({
  name: Schema.String,
  base: Schema.Literals(["empty", "ready", "heavy"]),
  /** Its plugins, when it names them; all of them otherwise. */
  plugins: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type SeedInfo = typeof SeedInfo.Type

export const SandboxInfo = Schema.Struct({
  home: Schema.String,
  /** Milliseconds between scripted steps. */
  pace: Schema.Number,
  /** Its base: `heavy` is `ready` with a long past, to measure it on. */
  profile: Schema.Literals(["empty", "ready", "heavy"]),
  /**
   * Whether `RestartSandbox` can start it again on a new home: only under `daive sandbox`, which
   * starts it again.
   */
  restartable: Schema.Boolean,
  /** The seed this home was seeded with; `null` before it is. */
  seed: Schema.NullOr(Schema.String),
  /** Every seed a new sandbox can start from, the bases first. */
  seeds: Schema.Array(SeedInfo),
  /**
   * The address of each plugin's fake remote, by plugin id: on `127.0.0.1`, on a port of its own,
   * only for the plugins whose sandbox entry serves one.
   */
  remotes: Schema.Record(Schema.String, Schema.String),
})
export type SandboxInfo = typeof SandboxInfo.Type

/** Something that can happen in the sandbox (`Happen`). */
export const CueInfo = Schema.Struct({
  /** `<plugin>/<name>`, or `core/<name>`. */
  id: Schema.String,
  plugin: Schema.String,
  name: Schema.String,
  description: Text,
  /** Whether it takes arguments. */
  takesArgs: Schema.Boolean,
  /**
   * Its arguments, one field each, when its schema is an object of properties (`cueArgsOf`);
   * otherwise, if it takes some, they are typed as JSON.
   */
  args: Schema.optionalKey(Schema.Array(CueArg)),
  /**
   * The pages it concerns, as route patterns under its plugin's pages (`/items`, `/item/*`, `/*`
   * for all of them): the Devtools show it first there.
   */
  routes: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type CueInfo = typeof CueInfo.Type

/**
 * A write a plugin's fake remote took in place of its real service (`FakeWrites.record`): what the
 * plugin would have sent, recorded so that I can see it.
 */
export const FakeWrite = Schema.Struct({
  plugin: Schema.String,
  /** What it is, in the plugin's words (`discussion.create`). */
  kind: Schema.String,
  /** The row of the plugin's store it is about. */
  entity: Schema.optionalKey(EntityRef),
  /** What the plugin sent, as plain JSON. */
  body: Schema.Unknown,
  /** When the fake took it, epoch milliseconds. */
  at: Schema.Number,
})
export type FakeWrite = typeof FakeWrite.Type

export class SandboxRpcs extends RpcGroup.make(
  Rpc.make("ListSandboxInfo", { success: SandboxInfo }),
  Rpc.make("ListCues", { success: Schema.Array(CueInfo) }),
  Rpc.make("Happen", {
    payload: { cue: Schema.String, args: Schema.optionalKey(Schema.Unknown) },
    error: Refused,
  }),
  /** The writes the fake remotes took, of `plugin` alone when given, the latest first. */
  Rpc.make("ListFakeWrites", {
    payload: { plugin: Schema.optionalKey(Schema.String) },
    success: Schema.Array(FakeWrite),
  }),
  /** The faults that hold now. */
  Rpc.make("ListFaults", { success: Schema.Array(SandboxFault) }),
  Rpc.make("WatchFaults", { success: Schema.Array(SandboxFault), stream: true }),
  /**
   * Sets a fault in place of the one of the same key. Refused for a fake remote the sandbox does
   * not serve.
   */
  Rpc.make("SetFault", { payload: { fault: SandboxFaultInput }, error: Refused }),
  Rpc.make("ClearFault", { payload: { fault: SandboxFaultKey } }),
  /** The pace of the scripted Claude Code from its next step, in milliseconds. */
  Rpc.make("SetPace", {
    payload: { pace: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10_000 })) },
  }),
  /**
   * Starts the sandbox again on a new home seeded with `seed` (one of `SandboxInfo.seeds`): it
   * answers, then stops, and `daive sandbox` starts it again on the same port. Refused when it is
   * not `restartable`.
   */
  Rpc.make("RestartSandbox", { payload: { seed: Schema.String }, error: Refused }),
  /**
   * The next session opened plays the scripted conversation `conversation`, with no visible
   * prefix; a later call takes its place. With `action` (`agent:review-security`), the next session
   * opened for that action only: sessions of other actions play as they would, so that several
   * opening at once each play their own. Refused for a conversation the sandbox does not have.
   */
  Rpc.make("PlayConversation", {
    payload: { conversation: Schema.String, action: Schema.optionalKey(Schema.String) },
    error: Refused,
  }),
) {}
