import { Context, type Effect, type Scope, type Stream } from "effect"
import type { PermissionHolder, Refused, Text } from "../contracts/index.ts"

/** A change of mine to what one holder may do: checked by the core against what I read. */
export interface PermissionChange {
  readonly holder: PermissionHolder
  /** The new values, by id: only permissions the holder has, that are not locked. */
  readonly values: Readonly<Record<string, string>>
}

/**
 * The things of one kind a plugin runs for me (my scripts, my agents), each with what it may do and
 * whether it asks first. The truth stays the plugin's own: this reads it and writes it where its
 * editor does.
 */
export interface PermissionBook {
  /** Lower case and dashes, unique in the plugin: `scripts`. */
  readonly name: string
  readonly label: Text
  /** What they may do without asking, in a sentence. */
  readonly help: Text
  /** Each one there is, at once and on every change. Followed only while my page is open. */
  readonly holders: Stream.Stream<ReadonlyArray<PermissionHolder>>
  /** Writes a change of mine, as if I had saved it in its editor. */
  readonly set: (change: PermissionChange) => Effect.Effect<void, Refused>
}

/**
 * What of this plugin acts without asking me, given to Settings › Permissions, each book until the
 * scope closes. A name that is not one, or registered twice, dies with a message.
 */
export class Permissions extends Context.Service<
  Permissions,
  {
    readonly register: (book: PermissionBook) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@daive/sdk/server/Permissions") {}
