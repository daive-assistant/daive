import { Effect, Schema } from "effect"
import { type ConditionType, parseFilter } from "../filters/filter.ts"
import { CheckKind } from "../receipts/Receipt.ts"
import { BridgeProblem } from "../secrets/Vault.ts"
import { PermissionMode } from "../sessions/PermissionMode.ts"
import { Effort } from "../sessions/Session.ts"
import { Issue, issueOf } from "../values/Issue.ts"
import { Text } from "../values/Text.ts"
import { Value } from "../values/Value.ts"
import { DEFAULT_WORKTREE_POLICY, WorktreePolicy } from "../workspaces/Workspace.ts"
import { SettingsMessages } from "./messages.ts"

/** A filter grammar (`FilterGrammar`) as data, for a list whose items are filters. */
const ListGrammar = Schema.Struct({
  fields: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      type: Schema.Literals([
        "path",
        "person",
        "label",
        "choice",
        "flag",
        "contains",
        "glob",
        "number",
      ] satisfies ReadonlyArray<ConditionType>),
      choices: Schema.optional(Schema.Array(Schema.String)),
    }),
  ),
})

const FieldBase = {
  /** Lower camel case, unique in the plugin: the key in settings.json / the vault. */
  name: Schema.String.check(Schema.isPattern(/^[a-z][A-Za-z0-9]{0,39}$/)),
  label: Text,
  /** One help line under the field. */
  help: Schema.optionalKey(Text),
  /** Fields with the same section are grouped under it, in order. */
  section: Schema.optionalKey(Text),
}

/**
 * It decides what acts without asking me: Settings › Permissions shows it too, beside the origins I
 * trust, which are always one.
 */
const PermissionFlag = { permission: Schema.optionalKey(Schema.Boolean) }

/** A field of a plugin's settings tab, declared statically (a `setting` of `@daive/sdk/plugin`). */
export const SettingsField = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("text"),
    ...FieldBase,
    placeholder: Schema.optionalKey(Schema.String),
    default: Schema.optionalKey(Schema.String),
    required: Schema.optionalKey(Schema.Boolean),
    /** `url`: http(s) only. */
    format: Schema.optionalKey(Schema.Literal("url")),
    /** A regular expression the value must match (`core.settings.pattern` otherwise). */
    pattern: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("secret"),
    ...FieldBase,
    required: Schema.optionalKey(Schema.Boolean),
    /**
     * Where the plugin sends it: an address, or the name of its setting that holds one. Suggested
     * to me when I add the secret; what I accept is kept in the vault, whatever this says later.
     */
    sentTo: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("select"),
    ...FieldBase,
    ...PermissionFlag,
    options: Schema.Array(Schema.Struct({ value: Schema.String, label: Text })),
    default: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("toggle"),
    ...FieldBase,
    ...PermissionFlag,
    default: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("number"),
    ...FieldBase,
    default: Schema.optionalKey(Schema.Number),
    min: Schema.optionalKey(Schema.Number),
    max: Schema.optionalKey(Schema.Number),
    step: Schema.optionalKey(Schema.Number),
    unit: Schema.optionalKey(Text),
  }),
  Schema.Struct({
    type: Schema.Literal("path"),
    ...FieldBase,
    directory: Schema.Boolean,
    default: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("list"),
    ...FieldBase,
    placeholder: Schema.optionalKey(Schema.String),
    default: Schema.optionalKey(Schema.Array(Schema.String)),
    /**
     * Each item is a filter of this grammar (`filters/filter.ts`), as text: one that does not
     * parse is refused, with why.
     */
    grammar: Schema.optionalKey(ListGrammar),
  }),
  /**
   * Web origins (`https://staging.example.com`) the plugin trusts. Trust is mine alone: a project
   * cannot fix it, and my settings page confirms each one I add.
   */
  Schema.Struct({
    type: Schema.Literal("origins"),
    ...FieldBase,
    placeholder: Schema.optionalKey(Schema.String),
  }),
]).pipe(Schema.toTaggedUnion("type"))
export type SettingsField = typeof SettingsField.Type

/** Whether `field` decides what acts without asking me (Settings › Permissions). */
export const isPermissionField = (field: SettingsField): boolean =>
  field.type === "origins" ||
  ((field.type === "toggle" || field.type === "select") && field.permission === true)

/**
 * One secret of a plugin, as far as the vault says: never its value nor a part of it. `closed`: the
 * vault is locked, so nobody knows whether it is set.
 */
export const SecretStatus = Schema.Struct({
  state: Schema.Literals(["set", "unset", "closed"]),
  updatedAt: Schema.NullOr(Schema.Number),
  /** An address the plugin asked to send it to, which I have not accepted. */
  waiting: Schema.NullOr(Schema.String),
  /** Why its bridge gives no value. */
  problem: Schema.NullOr(BridgeProblem),
})
export type SecretStatus = typeof SecretStatus.Type

/** What "Test connection" found: a summary and facts (user, version, scopes, expiry). */
export const CheckResult = Schema.Struct({
  ok: Schema.Boolean,
  summary: Text,
  facts: Schema.Array(
    Schema.Struct({
      label: Text,
      value: Schema.String,
      /** A date (ms since the epoch), shown in the reader's language instead of `value`. */
      at: Schema.optionalKey(Schema.Number),
      tone: Schema.Literals(["ok", "warn", "danger", "neutral"]),
    }),
  ),
  checkedAt: Schema.Number,
})
export type CheckResult = typeof CheckResult.Type

/** A plugin's tab under Settings › Plugins, generated from its fields. */
export const PluginSettingsState = Schema.Struct({
  plugin: Schema.String,
  fields: Schema.Array(SettingsField),
  /**
   * Non-secret values; a field never saved has its `default`, a field the project fixes (in its
   * `daive.config.ts`) has the project's value, whatever was saved.
   */
  values: Schema.Record(Schema.String, Value),
  /** The names of the fields the project fixes: shown read only, a change of one is refused. */
  fixed: Schema.Array(Schema.String),
  secrets: Schema.Record(Schema.String, SecretStatus),
  hasCheck: Schema.Boolean,
  issues: Schema.Array(Issue),
})
export type PluginSettingsState = typeof PluginSettingsState.Type

/** The park delay of a session, in minutes: its bounds and its default. */
export const PARK_AFTER_MINUTES = { min: 1, max: 24 * 60, default: 10 } as const

/** How many days an ended run is kept, counted from its end: its bounds and its default. */
export const KEEP_RUNS_DAYS = { min: 1, max: 3650, default: 30 } as const

/** How many places the runs' queue has: the runs that work at once, its bounds and its default. */
export const RUNS_AT_ONCE = { min: 1, max: 10, default: 4 } as const

/**
 * How many processes of Claude Code may work at once (a turn, or tasks in the background): beyond,
 * a turn I or a plugin would start waits for a place. Its bounds and its default.
 */
export const SESSIONS_AT_ONCE = { min: 1, max: 12, default: 6 } as const

/**
 * The guardrails of the firing engine (Settings › Automations): how many times a rule may start
 * alone in a day, and for one run's tree; how many rules may follow one another; how many places of
 * the queue what starts alone may take at once.
 */
export const AUTOMATIONS_PER_RULE_DAY = { min: 1, max: 100, default: 10 } as const
export const AUTOMATIONS_PER_RUN = { min: 1, max: 100, default: 20 } as const
export const AUTOMATIONS_DEPTH = { min: 1, max: 5, default: 3 } as const
export const AUTOMATIONS_AT_ONCE = { min: 1, max: 10, default: 3 } as const
/**
 * From what share of Claude's session or week window what starts alone leaves the room to my own
 * work (a percent): its bounds and its default; 100 never yields.
 */
export const AUTOMATIONS_QUOTA_YIELD_AT = { min: 50, max: 100, default: 80 } as const

/** A whole number within `bounds`; a file written before it reads as its default. */
const bounded = (bounds: {
  readonly min: number
  readonly max: number
  readonly default: number
}) =>
  Schema.Int.check(Schema.isBetween({ minimum: bounds.min, maximum: bounds.max })).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(bounds.default)),
  )

/**
 * The guardrails of the firing engine: a pause, and its caps. What a plugin launches alone
 * (`Triggers`) keeps to the pause, the cap of the day (each trigger as a rule) and the cap at
 * once as a rule's run does: it waits in the queue, never refused for them; past the cap of the
 * day, it waits for my go-ahead.
 */
export const Automations = Schema.Struct({
  /** Nothing new starts alone: what a rule or a plugin launches alone waits in the queue. */
  paused: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** Starts of one rule (or one trigger) alone in a day; beyond, its runs wait for my go-ahead. */
  perRuleDay: bounded(AUTOMATIONS_PER_RULE_DAY),
  /** Starts alone for one run's tree; beyond, they are skipped. */
  perRun: bounded(AUTOMATIONS_PER_RUN),
  /** Rules that follow one another, a rule's run firing the next; beyond, skipped. */
  depth: bounded(AUTOMATIONS_DEPTH),
  /** Places what starts alone may take at once; beyond, it waits in the queue. */
  atOnce: bounded(AUTOMATIONS_AT_ONCE),
  /**
   * What starts alone and opens Claude waits for the window to reset once the session's or the
   * week's passes this share (a percent); 100 never yields.
   */
  quotaYieldAt: bounded(AUTOMATIONS_QUOTA_YIELD_AT),
  /**
   * Nothing starts alone until then (epoch ms), as `paused` holds it, and then it expires by
   * itself: "Hold automatic work" of the menu of Claude's limit, until the window resets.
   */
  pausedUntil: Schema.NullOr(Schema.Number).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
})
export type Automations = typeof Automations.Type

/**
 * Until when what starts alone is held at `now`: `Infinity` while `paused`, the time of
 * `pausedUntil` while it is still to come, `null` when nothing holds it.
 */
export const aloneHeldUntil = (
  automations: Pick<Automations, "paused" | "pausedUntil">,
  now: number,
): number | null => {
  if (automations.paused) return Number.POSITIVE_INFINITY
  const until = automations.pausedUntil
  return until !== null && until > now ? until : null
}

export const DEFAULT_AUTOMATIONS: Automations = {
  paused: false,
  perRuleDay: AUTOMATIONS_PER_RULE_DAY.default,
  perRun: AUTOMATIONS_PER_RUN.default,
  depth: AUTOMATIONS_DEPTH.default,
  atOnce: AUTOMATIONS_AT_ONCE.default,
  quotaYieldAt: AUTOMATIONS_QUOTA_YIELD_AT.default,
  pausedUntil: null,
}

/** Nothing muted, nothing turned on, no notice of the browser's own. */
const DEFAULT_NOTIFICATION_PREFERENCES = {
  browser: false,
  muted: [] as ReadonlyArray<string>,
  unmuted: [] as ReadonlyArray<string>,
}

/**
 * What the person chose for this Daive. A key that comes later decodes with a default, so that an
 * older `settings.json` still reads.
 */
export const Preferences = Schema.Struct({
  theme: Schema.Literals(["system", "light", "dark"]),
  /** The policy given to a new workspace. */
  worktrees: WorktreePolicy,
  /**
   * Defaults of a new session (Settings › Sessions): its mode, model and effort (`null`: Claude
   * Code's own), and how long a request waits for me before it parks.
   */
  sessions: Schema.Struct({
    permissionMode: PermissionMode,
    model: Schema.NullOr(Schema.String),
    effort: Schema.NullOr(Effort),
    parkAfterMinutes: Schema.Int.check(
      Schema.isBetween({ minimum: PARK_AFTER_MINUTES.min, maximum: PARK_AFTER_MINUTES.max }),
    ),
    /** The processes that may work at once: beyond, a turn waits for a place. */
    atOnce: bounded(SESSIONS_AT_ONCE),
    /**
     * What I call a check beyond the vocabulary of the receipt (`./ci.sh`): a command that starts
     * with `prefix` counts as `checks`. Mine, on this machine; none by default.
     */
    checks: Schema.Array(
      Schema.Struct({ prefix: Schema.String, checks: Schema.Array(CheckKind) }),
    ).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  }),
  /**
   * What I am told (Settings › Notifications): whether the browser shows notices of its own, and
   * the kinds I turned off or on. A file written before this key reads as its default.
   */
  notifications: Schema.Struct({
    /** Whether a notice also shows as a notification of the browser, once it lets Daive. */
    browser: Schema.Boolean,
    /** `<source>/<kind>` (`noticeKey`) of the kinds I muted. A kind added later is on by default. */
    muted: Schema.Array(Schema.String),
    /** The kinds off by default (`NoticeKind.defaultOn: false`) that I turned on. */
    unmuted: Schema.Array(Schema.String),
  }).pipe(Schema.withDecodingDefaultKey(Effect.succeed(DEFAULT_NOTIFICATION_PREFERENCES))),
  /**
   * The runs (Settings › Runs): an ended run is deleted (its file, its log, its line, what its
   * kind kept of it) this many days after its end; the places of the queue, and its pause.
   */
  runs: Schema.Struct({
    keepDays: bounded(KEEP_RUNS_DAYS),
    /** The places of the queue: beyond, a run waits in Up next for one. */
    atOnce: bounded(RUNS_AT_ONCE),
    /** The queue is paused: what works goes on, nothing new starts. */
    paused: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  }).pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
  /** The guardrails of the rules that fire on events (Settings › Automations). */
  automations: Automations.pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
})
export type Preferences = typeof Preferences.Type

/** Every key of `Preferences` has a default: what a Daive without a `settings.json` uses. */
export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  worktrees: DEFAULT_WORKTREE_POLICY,
  sessions: {
    permissionMode: "default",
    model: null,
    effort: null,
    parkAfterMinutes: PARK_AFTER_MINUTES.default,
    atOnce: SESSIONS_AT_ONCE.default,
    checks: [],
  },
  notifications: DEFAULT_NOTIFICATION_PREFERENCES,
  runs: { keepDays: KEEP_RUNS_DAYS.default, atOnce: RUNS_AT_ONCE.default, paused: false },
  automations: DEFAULT_AUTOMATIONS,
}

/** A host as it is named, or an IPv6 address: no `*` that would read as "any of them". */
const HOST = /^(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?|\[[0-9a-f:.]+\])$/

/** `text` is the origin of a web address, written as a browser writes it, and nothing more. */
export const isWebOrigin = (text: string): boolean => {
  try {
    const url = new URL(text)
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin === text &&
      HOST.test(url.hostname)
    )
  } catch {
    return false
  }
}

const isHttpUrl = (text: string): boolean => {
  try {
    const url = new URL(text)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

const matches = (pattern: string, value: string): boolean => {
  try {
    return new RegExp(pattern, "u").test(value)
  } catch {
    // A pattern that does not compile is the plugin's bug: the value is not held against it.
    return true
  }
}

const isEmpty = (value: Value | undefined): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0)

const fieldIssue = (field: SettingsField, value: Value | undefined): Issue | null => {
  const at = field.name
  const required = (field.type === "text" || field.type === "secret") && field.required === true
  if (isEmpty(value)) {
    return required ? issueOf(SettingsMessages.text("required"), at) : null
  }
  const invalid = issueOf(SettingsMessages.text("invalid"), at)
  switch (field.type) {
    case "text":
    case "path": {
      if (typeof value !== "string") return invalid
      if (field.type === "text" && field.format === "url" && !isHttpUrl(value)) {
        return issueOf(SettingsMessages.text("url"), at)
      }
      if (field.type === "text" && field.pattern !== undefined && !matches(field.pattern, value)) {
        return issueOf(SettingsMessages.text("pattern"), at)
      }
      return null
    }
    case "secret":
      return null
    case "select":
      if (typeof value !== "string") return invalid
      return field.options.some((option) => option.value === value)
        ? null
        : issueOf(SettingsMessages.text("option"), at)
    case "toggle":
      return typeof value === "boolean" ? null : invalid
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) return invalid
      const below = field.min !== undefined && value < field.min
      const above = field.max !== undefined && value > field.max
      if (!below && !above) return null
      if (field.min !== undefined && field.max !== undefined) {
        return issueOf(SettingsMessages.text("range", { min: field.min, max: field.max }), at)
      }
      return field.min !== undefined
        ? issueOf(SettingsMessages.text("min", { min: field.min }), at)
        : issueOf(SettingsMessages.text("max", { max: field.max ?? 0 }), at)
    }
    case "list": {
      if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return invalid
      if (field.grammar === undefined) return null
      for (const item of value) {
        const parsed = parseFilter(field.grammar, item)
        if (parsed._tag === "Error") return issueOf(parsed.error.message, at)
      }
      return null
    }
    case "origins": {
      if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return invalid
      return value.every(isWebOrigin) ? null : issueOf(SettingsMessages.text("origin"), at)
    }
  }
}

/**
 * Issues of `values` against `fields`: `core.settings.required`, `core.settings.pattern`,
 * `core.settings.url`, `core.settings.range {min, max}` (`min {min}` or `max {max}` when the
 * field has one bound only), `core.settings.option`, why the first item of a list with a
 * `grammar` that is not a filter is not one (`core.filters.error.*`), each with `at` =
 * the field's name, and `core.settings.invalid` for a value of the wrong JSON type. Secrets are
 * checked only for `required` (set or not, from `secrets`). A value absent from `values` is
 * checked as its `default` would be: absent.
 */
export const settingsIssues = (
  fields: ReadonlyArray<SettingsField>,
  values: Readonly<Record<string, Value>>,
  secrets: Readonly<Record<string, SecretStatus>>,
): ReadonlyArray<Issue> =>
  fields.flatMap((field) => {
    if (field.type === "secret") {
      // A locked vault says nothing of it: not that it is missing.
      const unset = (secrets[field.name]?.state ?? "unset") === "unset"
      return field.required === true && unset
        ? [issueOf(SettingsMessages.text("required"), field.name)]
        : []
    }
    const value = Object.hasOwn(values, field.name) ? values[field.name] : undefined
    const issue = fieldIssue(field, value)
    return issue === null ? [] : [issue]
  })
