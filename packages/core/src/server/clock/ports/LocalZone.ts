import { Context, type Effect } from "effect"

/**
 * The machine's time zone now ("Europe/Paris"), read again at each look: "9 h" means 9 h where the
 * machine is. Its adapter is `SystemZone`; a test gives a fixed one.
 */
export class LocalZone extends Context.Service<
  LocalZone,
  { readonly now: Effect.Effect<string> }
>()("@daive/core/server/clock/LocalZone") {}
