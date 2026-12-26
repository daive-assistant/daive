import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { Text } from "../values/Text.ts"
import { PermissionsMessages } from "./messages.ts"

/** One way a permission may be set. */
export const PermissionOption = Schema.Struct({
  value: Schema.String,
  label: Text,
  /** Set so, it acts without asking me. */
  alone: Schema.Boolean,
})
export type PermissionOption = typeof PermissionOption.Type

/** One thing something of mine does, and whether it asks me first. */
export const Permission = Schema.Struct({
  /** Its key in its holder. */
  id: Schema.String,
  label: Text,
  /** Its technical name, in mono: a function, a command. */
  detail: Schema.optionalKey(Schema.String),
  /** The `value` of one of `options`. */
  value: Schema.String,
  options: Schema.Array(PermissionOption),
  /** Why it cannot be changed; none: it can. */
  locked: Schema.optionalKey(Text),
})
export type Permission = typeof Permission.Type

/** Something of mine that acts (a script, a workflow, an agent), with what it may do. */
export const PermissionHolder = Schema.Struct({
  /** Its key in its book. */
  id: Schema.String,
  label: Text,
  /** Its page in Daive, a route of the app. */
  route: Schema.optionalKey(Schema.String),
  /**
   * Why everything it does asks me, whatever its permissions say, until I review it on its page: it
   * is not as I approved it on this machine.
   */
  review: Schema.optionalKey(Text),
  /** The fingerprint of what is shown here: a change names it. */
  digest: Schema.String,
  /** None: it acts on nothing outside. */
  permissions: Schema.Array(Permission),
})
export type PermissionHolder = typeof PermissionHolder.Type

/** The things of one kind that act: a section of Settings › Permissions. */
export const PermissionGroup = Schema.Struct({
  /** Who gives it: a plugin's id, or `core`. */
  owner: Schema.String,
  /** Its key in its owner. */
  book: Schema.String,
  label: Text,
  help: Text,
  holders: Schema.Array(PermissionHolder),
})
export type PermissionGroup = typeof PermissionGroup.Type

/** The two values of most permissions. */
export const ASK = "ask"
export const AUTO = "auto"

/** The options of a permission that asks me each time, or acts without asking. */
export const ASK_OR_AUTO: ReadonlyArray<PermissionOption> = [
  { value: ASK, label: PermissionsMessages.text("ask"), alone: false },
  { value: AUTO, label: PermissionsMessages.text("auto"), alone: true },
]

/** A permission that asks me each time, or acts without asking (`auto`). */
export const askOrAuto = ({
  auto,
  ...rest
}: Omit<Permission, "value" | "options"> & { readonly auto: boolean }): Permission => ({
  ...rest,
  value: auto ? AUTO : ASK,
  options: ASK_OR_AUTO,
})

/** Whether `permission` of `holder` acts without asking me now. */
export const actsAlone = (
  holder: Pick<PermissionHolder, "review">,
  permission: Permission,
): boolean =>
  holder.review === undefined &&
  permission.options.some((one) => one.value === permission.value && one.alone)

/**
 * What acts without asking me, and what asks (Settings › Permissions). Only my page changes one:
 * nothing a script, a plugin or a session can call does.
 */
export class PermissionRpcs extends RpcGroup.make(
  /** Every section, the core's and the plugins', at once and on every change. */
  Rpc.make("WatchPermissions", { success: Schema.Array(PermissionGroup), stream: true }),
  /**
   * Sets permissions of one holder at once, by id. Refused when it is no longer as I read it
   * (`digest`), waits for my review, or when one of them is locked.
   */
  Rpc.make("SetPermissions", {
    payload: {
      owner: Schema.String,
      book: Schema.String,
      holder: Schema.String,
      digest: Schema.String,
      values: Schema.Record(Schema.String, Schema.String),
    },
    error: Refused,
  }),
) {}
