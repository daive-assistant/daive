import { Schema } from "effect"
import { Checks } from "../checks/Check.ts"
import { ANY_KIND } from "../values/FieldType.ts"
import { fingerprint } from "../values/fingerprint.ts"
import { Issue } from "../values/Issue.ts"
import { literal, Text } from "../values/Text.ts"
import { Value } from "../values/Value.ts"
import { WorkspaceHint } from "../workspaces/WorkspaceHint.ts"
import { OutputForm } from "./OutputForm.ts"
import { InputName, InputSpec, OutputSpec } from "./Specs.ts"

/**
 * What a launch does to the world, said in the dialog ("reads only", "changes files here",
 * "writes outside").
 * - `read`: nothing changes.
 * - `local`: files or git on this machine.
 * - `external`: another system (a forge, a chat).
 */
export const Effects = Schema.Literals(["read", "local", "external"])
export type Effects = typeof Effects.Type

/**
 * A field of the binding's target (built-in or the kind's); none = the target itself, as a
 * `LabelledRef`.
 * `pick`: the field is a list, and the person checks the items to use (threads to address). The
 * dialog shows a checklist; nothing is checked by default.
 */
export const FromTarget = Schema.Struct({
  from: Schema.Literal("target"),
  field: Schema.optionalKey(Schema.String),
  pick: Schema.optionalKey(Schema.Boolean),
})
/** A field of the workspace the run is placed in. */
export const FromWorkspace = Schema.Struct({
  from: Schema.Literal("workspace"),
  field: Schema.Literals(["id", "name", "path", "remote", "default_branch"]),
})
/** A fixed value. */
export const FromValue = Schema.Struct({ from: Schema.Literal("value"), value: Value })

/**
 * Where an input's value comes from, keyed by `from` so that it reads well in JSON:
 * `{ "from": "target", "field": "iid" }`. An input with no source is typed by the person. A value
 * typed by the person always wins, except over a `pick`, where the typed value must be a subset of
 * the field's list.
 */
export const Source = Schema.Union([FromTarget, FromWorkspace, FromValue]).pipe(
  Schema.toTaggedUnion("from"),
)
export type Source = typeof Source.Type

/**
 * Where it runs.
 * - `Here` (default): where the target is: the workspace's main folder, or the worktree when the
 *   target is a worktree.
 * - `Isolated`: a new (or reused) worktree. `name` and `base` are input names; without `name`,
 *   the target's built-in `name`; without `base`, the default branch. With `when`, the name of a
 *   boolean input, only when it is `true`, and `Here` otherwise ("Work on an isolated copy", the
 *   switch of a new session).
 * - `TargetBranch`: the target's branch (built-in `branch`), checked out in a worktree. Not
 *   offered on kinds without a branch.
 * - `NoWorkspace`: in no workspace: an empty folder of the run's own, which nobody is asked for and
 *   which goes with the run. Of the whole action, never of one binding, and only of a kind whose
 *   runs can (`ActionKind.withoutWorkspace`).
 */
export const PlacementRule = Schema.TaggedUnion({
  Here: {},
  Isolated: {
    name: Schema.optionalKey(InputName),
    base: Schema.optionalKey(InputName),
    when: Schema.optionalKey(InputName),
    /**
     * The branch the worktree creates or reuses, when it is not the name's: from this input, or
     * with `"target"` the target's built-in `branch` (an issue's `eng-7`, worktree `ENG-7`).
     * Without it, or when it gives nothing, the workspace's template makes it from the name.
     */
    branch: Schema.optionalKey(Schema.Union([InputName, Schema.Literal("target")])),
  },
  TargetBranch: {},
  NoWorkspace: {},
})
export type PlacementRule = typeof PlacementRule.Type

/**
 * One kind of target the action plugs onto, and how the target fills its inputs. A launch is on
 * one target of one binding.
 */
export const Binding = Schema.Struct({
  /** A target kind, or `"*"`: any kind (the core's session actions). */
  kind: Schema.String,
  /** The key of the target in `LaunchRequest.targets` and `Run.targets`. Default `target`. */
  role: Schema.optionalKey(InputName),
  /**
   * Only these targets of the kind, by id: the others are not offered it (`Need.NotOffered`), in
   * menus, the palette and the launch dialog alike. An action made for one target. Absent: every
   * target of the kind.
   */
  ids: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Input name → where its value comes from. */
  inputs: Schema.optionalKey(Schema.Record(InputName, Source)),
  /** Stages of the target at which the action is recommended (one-click "next step"). */
  recommendAt: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * Views of the kind (`ViewInfo.id`, a custom one too) in which the action is recommended: on a
   * target in one of them, after the stages of `recommendAt`.
   */
  recommendIn: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * Filters the person made on the kind (`FilterInfo.id`) whose targets get the action recommended:
   * on a target that passes one, after the stages of `recommendAt` and the views of `recommendIn`.
   */
  recommendWhen: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Overrides the action's placement for this kind. */
  placement: Schema.optionalKey(PlacementRule),
  /**
   * The action's name on this kind, in menus and the next-step button ("Start"), where the
   * action's own `button` label wins.
   */
  label: Schema.optionalKey(Text),
  /**
   * Its name when the work has begun: when the target's boolean field `field` is `true`
   * ("Resume", a worktree of its branch exists, which an `Isolated` launch reuses).
   */
  resume: Schema.optionalKey(Schema.Struct({ field: Schema.String, label: Text })),
})
export type Binding = typeof Binding.Type

/**
 * A kind's own binding to an action another plugin (or the core) defines: the core adds it to that
 * action's bindings, where it wins over a `"*"` one ("Start" on an issue is the core's
 * `session:isolated`, with the issue's branch, base and stage).
 */
export const KindBinding = Schema.Struct({
  action: Schema.Struct({ kind: Schema.String, name: Schema.String }),
  binding: Binding.mapFields(({ kind: _, ...rest }) => rest),
})
export type KindBinding = typeof KindBinding.Type

export const DEFAULT_ROLE = "target"
export const roleOf = (binding: Binding): string => binding.role ?? DEFAULT_ROLE

/** The binding an action without any has: launched on a workspace, picked in the dialog. */
export const IMPLICIT_BINDING: Binding = { kind: "workspace" }

/** What says where an action works and on what: a `Launchable`, an `ActionDef`, a file of mine. */
export interface Placed {
  readonly bindings: ReadonlyArray<Binding>
  readonly placement?: PlacementRule | undefined
}

/** Whether `action` works in no workspace (`PlacementRule.NoWorkspace`). */
export const isOutsideWorkspaces = ({ placement }: Pick<Placed, "placement">): boolean =>
  placement?._tag === "NoWorkspace"

/**
 * The bindings of `action`, or the implicit one when it has none: `{ kind: "workspace" }` (launched
 * on a workspace, picked in the dialog). None at all for an action that works in no workspace.
 */
export const effectiveBindings = (action: Placed): ReadonlyArray<Binding> =>
  action.bindings.length === 0 && !isOutsideWorkspaces(action)
    ? [IMPLICIT_BINDING]
    : action.bindings

/**
 * Whether `action` is launched on nothing when no target is named, and nobody is asked for one: it
 * works in no workspace, and plugs onto no kind of target of its own (none, or any).
 */
export const needsNoTarget = (action: Placed): boolean =>
  isOutsideWorkspaces(action) && action.bindings.every((binding) => binding.kind === ANY_KIND)

/**
 * What the next-step button shows: its label and its icon (`both`, the default), its label alone,
 * or its icon alone (the label then names it to screen readers and in its tooltip).
 */
export const ButtonDisplay = Schema.Literals(["both", "label", "icon"])
export type ButtonDisplay = typeof ButtonDisplay.Type

/**
 * How the next-step button shows an action when it recommends it on a target: a shorter label
 * ("Rebase" rather than its name "Rebase a branch"), an icon (a branch rather than ▶), a color
 * (sky rather than violet), and whether it shows both or one alone. Menus, the palette, the lists
 * and the launch dialog keep its name, and show its icon and color in place of its kind's. `icon`
 * is a lucide icon's name (`git-branch`): one the web does not draw shows ▶ on the button, its
 * kind's icon elsewhere. `color` is the name of a button color of the theme (`sky`): one the web
 * does not know shows violet on the button, its kind's color elsewhere.
 */
export const ButtonLook = Schema.Struct({
  label: Schema.optionalKey(Text),
  icon: Schema.optionalKey(Schema.String),
  /** Violet, the primary button's, without it. */
  color: Schema.optionalKey(Schema.String),
  /** `both` without it. */
  display: Schema.optionalKey(ButtonDisplay),
})
export type ButtonLook = typeof ButtonLook.Type

/** `ButtonLook` as a person writes it in a file (an agent's). */
export const ButtonFile = Schema.Struct({
  /** The button's label; the action's name without it. */
  label: Schema.optionalKey(Schema.String),
  /** A lucide icon's name (`git-branch`); ▶ without it. */
  icon: Schema.optionalKey(Schema.String),
  /** A button color of the theme (`sky`, `emerald`, `graphite`); violet without it. */
  color: Schema.optionalKey(Schema.String),
  /** `label` or `icon` to show it alone; both without it. */
  display: Schema.optionalKey(ButtonDisplay),
})
export type ButtonFile = typeof ButtonFile.Type

/** `display` as a file keeps it: only when it is not the default. */
const displayOf = (display: ButtonDisplay | undefined): { readonly display?: ButtonDisplay } =>
  display === undefined || display === "both" ? {} : { display }

/**
 * The look a file's `button` gives: its label as the person wrote it (`literal`, trimmed), its
 * icon, its color, what it shows; what is blank or the default is left out, and `undefined` when
 * nothing is left.
 */
export const buttonLookOf = (file: ButtonFile | undefined): ButtonLook | undefined => {
  const label = file?.label?.trim() ?? ""
  const icon = file?.icon?.trim() ?? ""
  const color = file?.color?.trim() ?? ""
  const look: ButtonLook = {
    ...(label === "" ? {} : { label: literal(label) }),
    ...(icon === "" ? {} : { icon }),
    ...(color === "" ? {} : { color }),
    ...displayOf(file?.display),
  }
  return Object.keys(look).length === 0 ? undefined : look
}

/**
 * `file` with its `button` set to `button`, or without one when `button` says nothing (blank
 * label, no icon, no color, both shown): what the editors write.
 */
export const withButtonFile = <A extends { readonly button?: ButtonFile }>(
  file: A,
  button: ButtonFile,
): A => {
  const { button: _, ...rest } = file
  const label = button.label ?? ""
  const icon = button.icon ?? ""
  const color = button.color ?? ""
  const kept: ButtonFile = {
    ...(label.trim() === "" ? {} : { label }),
    ...(icon === "" ? {} : { icon }),
    ...(color === "" ? {} : { color }),
    ...displayOf(button.display),
  }
  return (Object.keys(kept).length === 0 ? rest : { ...rest, button: kept }) as A
}

/** What says whether an action's targets offer it: they do, unless `inMenus` is `false`. */
export interface InMenus {
  readonly inMenus?: boolean | undefined
}

/** Whether the targets of `action` offer it in their menus. */
export const isInMenus = ({ inMenus }: InMenus): boolean => inMenus !== false

/** `action` offered by its targets or not; offered, the default, it says nothing of it. */
export const withInMenus = <A extends InMenus>(action: A, inMenus: boolean): A => {
  const { inMenus: _, ...rest } = action
  return (inMenus ? rest : { ...rest, inMenus }) as A
}

/** What an action kind lists: one per agent, the core's three session actions. */
export const ActionDef = Schema.Struct({
  /** Unique within its kind: lower case, digits, `-`. */
  name: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,63}$/)),
  label: Text,
  description: Text,
  /** Its next-step button, when it differs from its name, ▶ and violet. */
  button: Schema.optionalKey(ButtonLook),
  inputs: Schema.Array(InputSpec),
  outputs: Schema.Array(OutputSpec),
  /** How its outputs are made and shown (`OutputForm`); none: outputs as they are. */
  output: Schema.optionalKey(OutputForm),
  /** `[]`: launched on a workspace, or on nothing when it works in none (`effectiveBindings`). */
  bindings: Schema.Array(Binding),
  /** Default `Here`. */
  placement: Schema.optionalKey(PlacementRule),
  /**
   * Only in these workspaces, wherever its target is: it is not offered in another
   * (`Need.NotOffered`), nor launched there by anyone. Absent or empty: in every one.
   */
  workspaces: Schema.optionalKey(Schema.Array(WorkspaceHint)),
  /**
   * `false`: its targets do not offer it (`actionsFor`: their actions menu, their next step, the
   * launch dialog opened on them). Whoever names it still launches it: a session, a script, a
   * workflow, an automation, the palette, its own page. Absent = `true`.
   */
  inMenus: Schema.optionalKey(Schema.Boolean),
  effects: Effects,
  /**
   * Whether a person must be there. Absent = `true`. The mark is kept in every definition so that
   * what launches without the person finds it.
   */
  attended: Schema.optionalKey(Schema.Boolean),
  /**
   * One run at a time on a target. While a run of this definition is not ended (`isEnded`) on the
   * target a launch would use, the planner says `Need.Busy` and the launch is refused.
   * Absent = `false`.
   */
  exclusive: Schema.optionalKey(Schema.Boolean),
  /** The kind's own problems (e.g. `agent.instructions.empty`). The core adds its own (`launchableIssues`). */
  issues: Schema.Array(Issue),
  /** Absent: the core computes `fingerprint` of the definition. */
  digest: Schema.optionalKey(Schema.String),
  /**
   * The session tools its sessions are given by name, as it names them (an operation's id, a
   * plugin's offered tool `<plugin>.<name>`). Absent: none.
   */
  tools: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * The commands Daive runs in the run's folder once its body ended well, whose exit codes judge
   * the work (`Checks`). Copied into each run when it is made. Absent: none.
   */
  checks: Schema.optionalKey(Checks),
  /**
   * Why a run of it started alone (by a rule, a trigger) would wait for me, when it would: the
   * sentence a schedule shows beforehand ("The script's folder was never approved here, or
   * changed: its runs will wait for me."). Absent: nothing holds it. Said by its kind; the core
   * only copies it.
   */
  waitsAlone: Schema.optionalKey(Text),
  /**
   * The variables of the project it reads, by name. The core lists where each is used, keeps an
   * action that names one that is not there from starting, and makes its digest say that one is not
   * as I approved it. Absent: none.
   */
  variables: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type ActionDef = typeof ActionDef.Type

export const ActionKindInfo = Schema.Struct({
  /** Its name, global and with no prefix (`agent`, the core's `session`): one owner registers it. */
  kind: Schema.String,
  plugin: Schema.String,
  label: Text,
  /** Its name for many ("Agents"), for the filters. */
  plural: Schema.optionalKey(Text),
  /** It can take up again a run I paused or that stopped on an error. */
  resumes: Schema.optionalKey(Schema.Boolean),
  /** It has a path of its own that runs when I abandon one of its runs. */
  cancels: Schema.optionalKey(Schema.Boolean),
  /** Its runs can be launched as dry runs (`ActionKind.dryRuns`): "Dry run" is offered. */
  dryRuns: Schema.optionalKey(Schema.Boolean),
  /**
   * A run can take up the session of an ended run of the same action, with a message
   * (`ActionKind.continue`, `ChildLaunch.continues`).
   */
  continues: Schema.optionalKey(Schema.Boolean),
  /**
   * What a dry run of it does not hold, said where a person decides and where they read: `before`
   * under "Dry run" in the launch dialog, `after` on the run's banner (`ActionKind.dryRunNotice`).
   */
  dryRunNotice: Schema.optionalKey(Schema.Struct({ before: Text, after: Text })),
  /** Its runs lead to a page of Daive (`Run.page`): the launch dialog goes there, not to the run. */
  opensPage: Schema.optionalKey(Schema.Boolean),
  /** Each of its runs opens a session of Claude Code: held while Claude's limit is reached. */
  alwaysOpensSession: Schema.optionalKey(Schema.Boolean),
  /**
   * Its definitions work as subagents of a session (`ActionKind.subagent`): from a session, they
   * never run apart (`core_find_actions`, `core_launch`, `@run-`), only through `@agent-`.
   */
  subagents: Schema.optionalKey(Schema.Boolean),
  /** Its runs can work in no workspace (`ActionKind.withoutWorkspace`). */
  withoutWorkspace: Schema.optionalKey(Schema.Boolean),
})
export type ActionKindInfo = typeof ActionKindInfo.Type

/** Whether every run of the kind `kind` opens a session of Claude Code, as `kinds` tell. */
export const opensSessionOf = (kinds: ReadonlyArray<ActionKindInfo>, kind: string): boolean =>
  kinds.some((one) => one.kind === kind && one.alwaysOpensSession === true)

/** Whether the definitions of the kind `kind` work as subagents of a session, as `kinds` tell. */
export const worksAsSubagentOf = (kinds: ReadonlyArray<ActionKindInfo>, kind: string): boolean =>
  kinds.some((one) => one.kind === kind && one.subagents === true)

/** What is launched: an action, by its kind and its name within it (`agent`, `fix-ci`). */
export const Subject = Schema.Struct({ kind: Schema.String, name: Schema.String })
export type Subject = typeof Subject.Type

/** The kind of the core's own actions: a session opened where the run is placed. */
export const SESSION_KIND = "session"

/**
 * Whether Claude may find and launch `launchable` from a session: never the core's `session`
 * kind (a session it opened would have the tools in turn), never a kind whose definitions work as
 * subagents (`kinds`, `ActionKindInfo.subagents`): from a session, those work in its conversation,
 * never apart. The unlisted actions are not in `launchables` at all.
 */
export const launchableFromSession = (
  launchable: { readonly subject: Subject },
  kinds: ReadonlyArray<ActionKindInfo>,
): boolean =>
  launchable.subject.kind !== SESSION_KIND && !worksAsSubagentOf(kinds, launchable.subject.kind)

/** `agent:fix-ci`: a subject as one string (filters, maps, a session's `action`). */
export const subjectKey = (subject: Subject): string => `${subject.kind}:${subject.name}`

/** The inverse of `subjectKey`: split on the first `:` (a kind has none). */
export const parseSubjectKey = (key: string): Subject | null => {
  const at = key.indexOf(":")
  if (at <= 0 || at === key.length - 1) return null
  return { kind: key.slice(0, at), name: key.slice(at + 1) }
}

/**
 * What the planner, the menus and the dialog read of an action. The core builds it from an
 * `ActionDef` (`launchableOfAction`), adding the subject, the digest and its own issues.
 */
export const Launchable = Schema.Struct({
  subject: Subject,
  digest: Schema.String,
  label: Text,
  description: Text,
  /** `ActionDef.button`: the next-step button's label, icon and color. */
  button: Schema.optionalKey(ButtonLook),
  inputs: Schema.Array(InputSpec),
  outputs: Schema.Array(OutputSpec),
  /** `ActionDef.output`; absent for an action that declares no form. */
  output: Schema.optionalKey(OutputForm),
  bindings: Schema.Array(Binding),
  placement: PlacementRule,
  /** `ActionDef.workspaces`; absent for an action that works in every one. */
  workspaces: Schema.optionalKey(Schema.Array(WorkspaceHint)),
  /** `ActionDef.inMenus`: `false` when its targets do not offer it, absent otherwise. */
  inMenus: Schema.optionalKey(Schema.Boolean),
  effects: Effects,
  /** The kind's and the core's: any issue disables it in menus, with its reasons. */
  issues: Schema.Array(Issue),
  /** `ActionDef.exclusive`. */
  exclusive: Schema.optionalKey(Schema.Boolean),
  /** `ActionDef.tools`: the session tools it names; absent for an action that names none. */
  tools: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The page of Daive where I edit its definition, when its kind has one. Absent: none to link to. */
  editor: Schema.optionalKey(Schema.String),
  /** `ActionDef.checks`; absent for an action that declares none. */
  checks: Schema.optionalKey(Checks),
  /** `ActionDef.waitsAlone`; absent when nothing holds a run started alone. */
  waitsAlone: Schema.optionalKey(Text),
  /** `ActionDef.variables`; absent for an action that reads none. */
  variables: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type Launchable = typeof Launchable.Type

/** `Here`, the placement of a definition that says none. */
export const DEFAULT_PLACEMENT: PlacementRule = { _tag: "Here" }

/**
 * The launchable of the definition `def` of the action kind `kind`: its digest is `def.digest`, else
 * the fingerprint of the definition; `extraIssues` are the core's (`launchableIssues`), added to the
 * kind's own.
 */
export const launchableOfAction = (
  kind: string,
  def: ActionDef,
  extraIssues: ReadonlyArray<Issue> = [],
): Launchable => ({
  subject: { kind, name: def.name },
  digest: def.digest ?? fingerprint(Schema.encodeSync(ActionDef)(def) as Value),
  label: def.label,
  description: def.description,
  ...(def.button === undefined ? {} : { button: def.button }),
  inputs: def.inputs,
  outputs: def.outputs,
  ...(def.output === undefined ? {} : { output: def.output }),
  bindings: def.bindings,
  placement: def.placement ?? DEFAULT_PLACEMENT,
  ...(def.workspaces === undefined || def.workspaces.length === 0
    ? {}
    : { workspaces: def.workspaces }),
  ...(isInMenus(def) ? {} : { inMenus: false }),
  effects: def.effects,
  issues: [...def.issues, ...extraIssues],
  ...(def.exclusive === true ? { exclusive: true } : {}),
  ...(def.tools === undefined || def.tools.length === 0 ? {} : { tools: def.tools }),
  ...(def.checks === undefined ? {} : { checks: def.checks }),
  ...(def.waitsAlone === undefined ? {} : { waitsAlone: def.waitsAlone }),
  ...(def.variables === undefined || def.variables.length === 0
    ? {}
    : { variables: def.variables }),
})
