import { Text } from "@daive/sdk/contracts"
import { Context, type Effect, Schema } from "effect"

/** A clone or a copy that did not happen; `timedOut`: it took longer than allowed. */
export class CloneFailed extends Schema.TaggedError<CloneFailed>()("CloneFailed", {
  message: Text,
  timedOut: Schema.Boolean,
}) {}

/**
 * Copies into a new worktree what git ignores in the main checkout, without filling the disk: a
 * folder is cloned (its data shared until it changes) or left out, never copied in full. The real
 * adapter is `NodeCloner`.
 */
export class Cloner extends Context.Service<
  Cloner,
  {
    /**
     * Whether folders of `from` can be cloned into `into` (a folder that exists): `null` when they
     * can, else why not. Asks the disk once per pair of disks, with a probe file it deletes.
     */
    readonly whyNot: (from: string, into: string) => Effect.Effect<Text | null>
    /** The folder `from` cloned as `to` (which does not exist): never a full copy; at most 60 s. */
    readonly clone: (from: string, to: string) => Effect.Effect<void, CloneFailed>
    /**
     * The file `from` as `to` (which does not exist), with its mode: cloned or copied up to 1 MiB,
     * cloned or refused beyond.
     */
    readonly copy: (from: string, to: string) => Effect.Effect<void, CloneFailed>
  }
>()("@daive/core/server/workspaces/Cloner") {}
