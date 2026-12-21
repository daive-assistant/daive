import { Effect, Option, Schema, SchemaGetter } from "effect"
import { PermissionMode } from "../sessions/PermissionMode.ts"

/**
 * Who answers for a run: `me`, I was there when it started (my launch, my go-ahead); `rule`,
 * something I set up acts without my gesture at that moment (a rule that fired alone); `nobody`,
 * code (a plugin alone, a plugin's Resume).
 */
export const Behind = Schema.Literals(["me", "rule", "nobody"])
export type Behind = typeof Behind.Type

/**
 * What a run may do, written on it when it is launched and kept in its file: the one thing the
 * guards read. `LaunchedBy` tells who launched it, and authorizes nothing. A child gets its
 * parent's, narrowed (`narrow`), never more.
 */
export const Grant = Schema.Struct({
  /** `me`: I was there when it started; `rule`: something I set up acts without my gesture now; `nobody`: code. */
  behind: Behind,
  /** The widest permission mode its sessions may open in. */
  maxMode: PermissionMode,
  /** How many launches may still follow one another below it. */
  depth: Schema.Int,
  /** How many runs its whole tree may start, for its whole life. */
  starts: Schema.Int,
  /** Kept for the shape of the rights; nothing sets nor reads it yet. */
  budgetUsd: Schema.NullOr(Schema.Number),
  /**
   * A dry run: what would leave through Daive is held and shown, never sent. At each door a write
   * leaves by (a body's function, a session's tool of Daive, what Claude Code asks permission for)
   * the call is kept (`WouldDo`) and answered as held; the run goes on to its end. Its sessions
   * open `isolated`, in `default` (or `plan`), and their mode does not change. Inherited by every
   * step (`narrow`).
   */
  shadow: Schema.Boolean,
  /** My gesture on this very run: the launch dialog, my go-ahead. Never inherited. */
  gesture: Schema.Boolean,
})
export type Grant = typeof Grant.Type

/** What a root run starts with, besides who is behind it and its mode. */
export const ROOT = { depth: 16, starts: 1000, budgetUsd: null, shadow: false } as const

/** A launch of mine: the launch dialog, my go-ahead, "Run again". */
export const ME_GRANT: Grant = { behind: "me", maxMode: "auto", ...ROOT, gesture: true }

/** What an unreadable grant becomes: it may read, and nothing else. */
export const NARROWEST: Grant = {
  behind: "nobody",
  maxMode: "plan",
  depth: 0,
  starts: 0,
  budgetUsd: 0,
  shadow: true,
  gesture: false,
}

const decodeStrict = Schema.decodeUnknownOption(Grant, { onExcessProperty: "error" })

/** A grant read from a file: a missing, unknown or ill-typed field closes it (`NARROWEST`). */
export const grantFromFile = (raw: unknown): Grant =>
  Option.getOrElse(decodeStrict(raw), () => NARROWEST)

/**
 * The field as files hold it: decoded through `grantFromFile`, never a failure of the whole file. A
 * key that is absent reads as `NARROWEST` too.
 */
export const StoredGrant = Schema.Unknown.pipe(
  Schema.decodeTo(Grant, {
    decode: SchemaGetter.transform(grantFromFile),
    encode: SchemaGetter.transform((grant: Grant): unknown => grant),
  }),
  Schema.withDecodingDefaultKey(Effect.succeed(null)),
)

/**
 * The mode a session of a dry run opens in, its kind asking for `mode`: `plan` stays `plan`, any
 * other is `default`, so that Claude Code asks before it acts and Daive holds what it asks.
 */
export const dryRunModeOf = (mode: PermissionMode): PermissionMode =>
  mode === "plan" ? "plan" : "default"

/** The permission modes, from the one that does the least without me to the one that does the most. */
export const MODE_ORDER: ReadonlyArray<PermissionMode> = ["plan", "default", "acceptEdits", "auto"]

const rankOf = (mode: PermissionMode) => MODE_ORDER.indexOf(mode)

/**
 * The mode of a session whose kind asks for `asked`, when it may have `most` at most: `asked` when
 * it does no more without me than `most`, else `most`. A kind that asks for none gets `most`.
 */
export const modeAtMost = (
  asked: PermissionMode | undefined,
  most: PermissionMode,
): PermissionMode => (asked === undefined || rankOf(asked) > rankOf(most) ? most : asked)

const BEHIND_ORDER: ReadonlyArray<Behind> = ["me", "rule", "nobody"]

const fewer = (a: number, b: number | undefined) =>
  Math.max(0, b === undefined ? a : Math.min(a, b))

/**
 * What a child gets: never more than its parent, field by field. A field `asked` leaves out keeps
 * the parent's. `behind`, the weakest (`me` > `rule` > `nobody`); `maxMode`, the narrowest;
 * `depth` and `starts`, the smallest, never under 0; `budgetUsd`, the smallest (`null` is no
 * bound); `shadow`, if either is; `gesture`, always `false`. Pure.
 */
export const narrow = (parent: Grant, asked: Partial<Grant>): Grant => {
  const behind =
    asked.behind === undefined
      ? parent.behind
      : (BEHIND_ORDER[
          Math.max(BEHIND_ORDER.indexOf(parent.behind), BEHIND_ORDER.indexOf(asked.behind))
        ] ?? "nobody")
  const budgetUsd =
    asked.budgetUsd === undefined || asked.budgetUsd === null
      ? parent.budgetUsd
      : parent.budgetUsd === null
        ? Math.max(0, asked.budgetUsd)
        : Math.max(0, Math.min(parent.budgetUsd, asked.budgetUsd))
  return {
    behind,
    maxMode: modeAtMost(asked.maxMode, parent.maxMode),
    depth: fewer(parent.depth, asked.depth),
    starts: fewer(parent.starts, asked.starts),
    budgetUsd,
    shadow: parent.shadow || asked.shadow === true,
    gesture: false,
  }
}
