import { Context, type Stream } from "effect"
import type { Plugin } from "../contracts/index.ts"

/** The plugins of the project and their states, read-only: the same values as `WatchPlugins`. */
export class Plugins extends Context.Service<
  Plugins,
  {
    /** Every plugin the project lists, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<Plugin>>
  }
>()("@daive/sdk/server/Plugins") {}
