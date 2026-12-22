import {
  CORE_RULES_OWNER,
  type Grant,
  NARROWEST,
  type PermissionMode,
  type Run,
  type Text,
} from "@daive/sdk/contracts"
import { RunsWebMessages } from "../messages.ts"

/** The sentence that says who answers for a run, by its key in `web.runs` (`answers.<key>`). */
export type AnswersKey =
  | "me"
  | "ruleAlone"
  | "ruleReleased"
  | "plugin"
  | "pluginReleased"
  | "step"
  | "claude"
  | "tool"
  | "meFrom"
  | "unreadable"

/** The icon beside it, which says the same as its first words. */
export type AnswersIcon = "me" | "rule" | "plugin" | "step" | "claude" | "unreadable"

/** What the sentence names: a rule, the run it is a step of, a session, or a plugin. */
export type AnswersRef =
  | { readonly _tag: "Rule"; readonly rule: string; readonly name: string }
  | { readonly _tag: "Run"; readonly run: string }
  | { readonly _tag: "Session"; readonly session: string }
  | { readonly _tag: "Plugin"; readonly plugin: string }

export interface Answers {
  readonly key: AnswersKey
  readonly icon: AnswersIcon
  readonly ref: AnswersRef | null
}

/** A grant that could not be read from its file: it was closed to `NARROWEST`. */
export const isUnreadable = (grant: Grant): boolean =>
  grant.behind === NARROWEST.behind &&
  grant.maxMode === NARROWEST.maxMode &&
  grant.depth === NARROWEST.depth &&
  grant.starts === NARROWEST.starts &&
  grant.budgetUsd === NARROWEST.budgetUsd &&
  grant.shadow === NARROWEST.shadow &&
  grant.gesture === NARROWEST.gesture

/**
 * A dry run as its page tells it (banner, chip, "Run for real"). A grant that could not be read is
 * held as a dry run too, but its page says the sentence of an unreadable grant, alone.
 */
export const isDryRun = (grant: Grant): boolean => grant.shadow && !isUnreadable(grant)

/**
 * A rule's name as the run names it: its name when it fired, else its id (without `core/` for a
 * rule of mine, whole for a plugin's).
 */
const ruleNameOf = (rule: string, name: string | undefined): string => {
  if (name !== undefined && name.trim() !== "") return name
  const mine = `${CORE_RULES_OWNER}/`
  return rule.startsWith(mine) ? rule.slice(mine.length) : rule
}

/**
 * Who answers for a run, as the line under its title says it. A grant that could not be read says
 * so before anything else; a step names its parent; otherwise how it was launched tells.
 */
export const answersOf = (run: Pick<Run, "grant" | "parent" | "launchedBy">): Answers => {
  if (isUnreadable(run.grant)) return { key: "unreadable", icon: "unreadable", ref: null }
  if (run.parent !== null) {
    return { key: "step", icon: "step", ref: { _tag: "Run", run: run.parent } }
  }
  const by = run.launchedBy
  switch (by._tag) {
    case "Me":
      return { key: "me", icon: "me", ref: null }
    case "Rule":
      return {
        key: by.released === true ? "ruleReleased" : "ruleAlone",
        icon: "rule",
        ref: { _tag: "Rule", rule: by.rule, name: ruleNameOf(by.rule, by.name) },
      }
    case "Trigger": {
      const cut = by.trigger.indexOf("/")
      const plugin = cut === -1 ? by.trigger : by.trigger.slice(0, cut)
      // Past its cap it waited on me; my go-ahead put me behind it (`Gate.approve`).
      const key = run.grant.behind === "me" ? "pluginReleased" : "plugin"
      return { key, icon: "plugin", ref: { _tag: "Plugin", plugin } }
    }
    case "Session":
      return by.by === "claude"
        ? {
            // A tool of a plugin launched it to answer Claude: no card asked me.
            key: by.tool === undefined ? "claude" : "tool",
            icon: "claude",
            ref: { _tag: "Session", session: by.session },
          }
        : { key: "meFrom", icon: "me", ref: { _tag: "Session", session: by.session } }
    case "Run":
      // A step always has its parent; kept for a record that lost it.
      return { key: "step", icon: "step", ref: { _tag: "Run", run: by.run } }
  }
}

/** The page a named rule, run or session opens; a plugin is named, not linked. */
export const answersHrefOf = (ref: AnswersRef): string | null => {
  switch (ref._tag) {
    case "Rule":
      return `/automations?rule=${encodeURIComponent(ref.rule)}`
    case "Run":
      return `/runs/${encodeURIComponent(ref.run)}`
    case "Session":
      return `/sessions/${encodeURIComponent(ref.session)}`
    case "Plugin":
      return null
  }
}

/** Where the read of what a ref names stands: its parent run, its session, the rules. */
export type RefState =
  | { readonly _tag: "Reading" }
  | { readonly _tag: "Found"; readonly name: string }
  | { readonly _tag: "Gone" }
  | { readonly _tag: "Failed" }

/** What the sentence shows of what it names, and whether it is a link. */
export interface RefShown {
  readonly text: Text
  readonly link: boolean
}

/**
 * The name in the sentence: while it is read, and when the read failed, the id in plain words;
 * once read, its name; gone, its name or id and `(no longer here)`, with no link. A rule is named
 * by the run itself, so it shows its name at once. A plugin is never a link.
 */
export const refShownOf = (ref: AnswersRef, state: RefState): RefShown => {
  if (ref._tag === "Plugin") return { text: { literal: ref.plugin }, link: false }
  const first = ref._tag === "Rule" ? ref.name : idOf(ref)
  switch (state._tag) {
    case "Gone":
      return { text: RunsWebMessages.text("answers.gone", { name: first }), link: false }
    case "Found":
      return { text: { literal: ref._tag === "Rule" ? ref.name : state.name }, link: true }
    case "Reading":
    case "Failed":
      return { text: { literal: first }, link: true }
  }
}

const idOf = (ref: Exclude<AnswersRef, { _tag: "Rule" | "Plugin" }>): string =>
  ref._tag === "Run" ? ref.run : ref.session

/** The name of the parameter of `answers.<key>` that holds what it names, if it has one. */
export const answersParamOf = (
  key: AnswersKey,
): "rule" | "plugin" | "parent" | "session" | null => {
  switch (key) {
    case "ruleAlone":
    case "ruleReleased":
      return "rule"
    case "plugin":
    case "pluginReleased":
      return "plugin"
    case "step":
      return "parent"
    case "claude":
    case "tool":
    case "meFrom":
      return "session"
    case "me":
    case "unreadable":
      return null
  }
}

/**
 * A sentence cut around the one place `mark` stands in it, so that what it names is drawn there (a
 * link); `null` when the mark is not in it once.
 */
export const cutAround = (
  sentence: string,
  mark: string,
): readonly [before: string, after: string] | null => {
  const at = sentence.indexOf(mark)
  if (at === -1 || sentence.indexOf(mark, at + mark.length) !== -1) return null
  return [sentence.slice(0, at), sentence.slice(at + mark.length)]
}

/**
 * What a run may do, unfolded under the sentence: the widest mode of its sessions, how many runs
 * its tree may start (or none), that its sessions may not write outside when nobody is behind it,
 * and that each write through Daive asks. `modeWord` names a mode in plain words.
 */
export const boundsOf = (
  grant: Grant,
  modeWord: (mode: PermissionMode) => Text,
): ReadonlyArray<Text> => [
  RunsWebMessages.text("bounds.mode", { mode: modeWord(grant.maxMode) }),
  grant.depth <= 0 || grant.starts <= 0
    ? RunsWebMessages.text("bounds.none")
    : RunsWebMessages.text("bounds.tree", { starts: grant.starts, depth: grant.depth }),
  ...(grant.behind === "nobody" ? [RunsWebMessages.text("bounds.refused")] : []),
  RunsWebMessages.text("bounds.writes"),
]
