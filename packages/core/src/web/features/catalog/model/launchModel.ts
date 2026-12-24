import {
  type ActionDef,
  admit,
  bindingFor,
  type CatalogSnapshot,
  type Checkout,
  type Choices,
  claimsOf,
  effectiveBindings,
  forecast,
  type GateRun,
  type Issue,
  isDaivePage,
  isRestricted,
  isStepIn,
  issuePlace,
  issueText,
  type Launchable,
  LaunchMessages,
  type LaunchPlan,
  type LaunchRequest,
  literal,
  type MenuContext,
  NEW_SESSION,
  type Need,
  NO_CHOICES,
  needsNoTarget,
  type PageReading,
  type PlannedPlacement,
  placeOfNew,
  type QueueView,
  type ReadRequest,
  type ReadState,
  type Reuse,
  type RunStart,
  rankOf,
  ranksFor,
  readKeyOf,
  SESSION_ACTION_KIND,
  type Subject,
  subjectKey,
  type TargetRef,
  type TargetSummary,
  type Text,
  type Value,
  WORKSPACE_KIND,
  type Workspace,
  workspacesFor,
} from "@daive/sdk/contracts"
import { CatalogWebMessages } from "../messages.ts"

const text = CatalogWebMessages.text

/** Whether launching `subject` opens a session I go to at once. */
export const opensSession = (subject: Subject): boolean => subject.kind === SESSION_ACTION_KIND

/** Whether launching `subject` leads to a page of Daive its run gives (`ActionKindInfo.opensPage`). */
export const opensPage = (catalog: CatalogSnapshot, subject: Subject): boolean =>
  catalog.actionKinds.some((one) => one.kind === subject.kind && one.opensPage === true)

/**
 * The name a session takes when I give none: its folder's, as the server derives it. Only for a
 * session that works in a folder already there; a new copy needs a name of its own.
 */
export const sessionNamePlaceholder = (
  subject: Subject,
  placement: LaunchPlan["placement"],
): string | null => {
  if (!opensSession(subject)) return null
  const checkout = placement?.checkout
  if (checkout?._tag !== "Main" && checkout?._tag !== "Existing") return null
  const folder = placement?.path
    .split(/[\\/]/)
    .filter((part) => part !== "")
    .at(-1)
  return folder ?? null
}

/** What the menus and the dialog read of the catalog and the workspaces. */
export const menuContextOf = (
  catalog: CatalogSnapshot,
  workspaces: ReadonlyArray<Workspace>,
): MenuContext => ({
  kinds: catalog.targetKinds,
  launchables: catalog.launchables,
  workspaces,
  actionKinds: catalog.actionKinds,
})

/** What the dialog starts from: nothing, what a run confirmed ("Run again"), or what a plugin gives. */
export const choicesOf = (
  prefill:
    | {
        readonly inputs?: Readonly<Record<string, Value>> | undefined
        readonly workspace?: string | null | undefined
      }
    | undefined,
): Choices =>
  prefill === undefined
    ? NO_CHOICES
    : { inputs: prefill.inputs ?? {}, workspace: prefill.workspace ?? null }

/**
 * How "Launch" leaves the queue: the start the caller opened the dialog with (`LaunchPrefill.start`,
 * "Not before 14:00"), else in its turn (`undefined`: the request carries none). A start the person
 * asks for ("Start now") is `how`, and wins.
 */
export const startOfLaunch = (
  how: RunStart | undefined,
  prefilled: RunStart | undefined,
): RunStart | undefined => how ?? prefilled

/** `request`, as planned, with what its caller said of the launch beside its values. */
export const requestWith = (
  request: LaunchRequest,
  said: { readonly reuse?: Reuse | null; readonly reading?: PageReading | undefined },
): LaunchRequest => ({
  ...request,
  ...(said.reuse == null ? {} : { reuse: said.reuse }),
  ...(said.reading === undefined ? {} : { reading: said.reading }),
})

/** The reads the plan asks for that nobody started yet. */
export const readsToStart = (
  plan: LaunchPlan,
  reads: Readonly<Record<string, ReadState>>,
): ReadonlyArray<ReadRequest> => plan.reads.filter((request) => !(readKeyOf(request) in reads))

/** The value each field shows: what the plan resolved, typed or not. */
export const valuesOf = (plan: LaunchPlan): Readonly<Record<string, Value>> =>
  Object.fromEntries(plan.inputs.map((input) => [input.name, input.value]))

/** What is wrong with a field: an invalid value, or a read that failed. */
export const fieldIssuesOf = (plan: LaunchPlan): Readonly<Record<string, Text>> => {
  const issues: Record<string, Text> = {}
  for (const need of plan.needs) {
    if (need._tag !== "Input" || need.issue === null) continue
    issues[issuePlace(need.name, need.issue)] ??= issueText(need.issue)
  }
  for (const input of plan.inputs) {
    if (input.note !== null && !(input.name in issues)) issues[input.name] = input.note
  }
  return issues
}

const labelOfInput = (launchable: Launchable | null, name: string): Text =>
  launchable?.inputs.find((one) => one.name === name)?.label ?? literal(name)

const kindLabel = (catalog: CatalogSnapshot, kind: string): Text =>
  catalog.targetKinds.find((one) => one.kind === kind)?.label ?? literal(kind)

/**
 * What still stops the launch, one sentence each, in the planner's order. The fields say the rest
 * of an input's need, and `Workspace` is the picker: none of them repeats here.
 */
export const needTexts = (
  needs: ReadonlyArray<Need>,
  launchable: Launchable | null,
  catalog: CatalogSnapshot,
): ReadonlyArray<Text> => {
  const sentencesOf = (need: Need): ReadonlyArray<Text> => {
    switch (need._tag) {
      case "Issues":
        return need.issues.map(issueText)
      case "NotOffered":
        return [
          need.only === undefined
            ? text("need.notOffered", { kind: kindLabel(catalog, need.kind) })
            : text("need.elsewhere", { workspaces: need.only.join(", ") }),
        ]
      case "Target":
        return [text("need.target", { kind: kindLabel(catalog, need.kind) })]
      case "TargetGone":
        return [need.reason]
      case "TooMany":
        return [text("need.tooMany", { max: need.max })]
      case "Workspace":
        return [text("need.workspace")]
      case "NoWorkspace":
      case "Checkout":
        return [need.reason]
      case "Input":
        return need.issue === null
          ? [text("need.input", { input: labelOfInput(launchable, need.name) })]
          : []
      case "Reading":
        return [text("need.reading", { input: labelOfInput(launchable, need.name) })]
      case "Changed":
        return [text("need.changed")]
      case "Busy":
        return [LaunchMessages.text("busy", { target: need.target.label })]
    }
  }
  return needs.flatMap(sentencesOf)
}

/** Where it runs, in words: "new worktree fix-ci (from main)"; its own folder in no workspace. */
export const checkoutText = (checkout: Checkout | null): Text => {
  if (checkout === null) return text("checkout.own")
  switch (checkout._tag) {
    case "Main":
      return text("checkout.main")
    case "Existing":
      return text("checkout.existing", { branch: checkout.branch })
    case "Isolated":
      return checkout.base === null
        ? text("checkout.isolated", { branch: checkout.branch })
        : text("checkout.isolatedFrom", { branch: checkout.branch, base: checkout.base })
    case "Branch":
      return text("checkout.branch", { branch: checkout.branch })
  }
}

/** The workspace's name, or its id while the list is not there. */
export const workspaceName = (workspaces: ReadonlyArray<Workspace>, id: string): string =>
  workspaces.find((one) => one.id === id)?.name ?? id

/** The options of the workspace picker: the linked ones first. */
export const workspaceOptions = (
  need: Extract<Need, { readonly _tag: "Workspace" }>,
  workspaces: ReadonlyArray<Workspace>,
): ReadonlyArray<{ readonly value: string; readonly label: string; readonly linked: boolean }> => {
  const linked = new Set(need.linked)
  return need.options
    .toSorted((a, b) => Number(linked.has(b)) - Number(linked.has(a)))
    .map((id) => ({ value: id, label: workspaceName(workspaces, id), linked: linked.has(id) }))
}

/** The summary of a placement for the dialog; `workspace` is `null` when it works in none. */
export const placementOf = (
  placement: PlannedPlacement | null,
  workspaces: ReadonlyArray<Workspace>,
): { readonly workspace: string | null; readonly checkout: Text; readonly path: string } | null =>
  placement === null
    ? null
    : {
        workspace:
          placement.workspace === null ? null : workspaceName(workspaces, placement.workspace),
        checkout: checkoutText(placement.checkout),
        path: placement.path,
      }

/**
 * Whether a dialog opened on no target picks a workspace as its target ("New session" from the
 * palette): the action launches from a workspace, by a binding of its own or the implicit one of
 * no binding.
 */
export const picksWorkspace = (launchable: Launchable): boolean =>
  effectiveBindings(launchable).some((binding) => binding.kind === WORKSPACE_KIND)

/**
 * What the palette offers to launch from no target ("Launch…"): the actions that need none, and
 * those that launch from a workspace picked in the dialog, one of `workspaces` at least when they are restricted to some, and
 * have no issue, in the catalog's order. "New session" is left
 * out: the palette has its own command for it.
 */
export const paletteLaunchables = (
  launchables: ReadonlyArray<Launchable>,
  workspaces: ReadonlyArray<Workspace>,
): ReadonlyArray<Launchable> => {
  const newSession = subjectKey(NEW_SESSION)
  return launchables.filter(
    (launchable) =>
      launchable.issues.length === 0 &&
      (needsNoTarget(launchable) || picksWorkspace(launchable)) &&
      (!isRestricted(launchable) || workspacesFor(launchable, workspaces).length > 0) &&
      subjectKey(launchable.subject) !== newSession,
  )
}

/** Where a target found by its reference (the palette's "Open by reference") leads. */
export type TargetOpening =
  | { readonly _tag: "Page"; readonly href: string }
  | { readonly _tag: "Outside"; readonly url: string }
  | { readonly _tag: "Actions"; readonly target: TargetRef }

/**
 * Its page in Daive when it has one, else its page outside, else the launch dialog on it, where I
 * pick what to do with it.
 */
export const openingOf = (target: TargetSummary): TargetOpening =>
  target.href !== null
    ? { _tag: "Page", href: target.href }
    : target.url !== null
      ? { _tag: "Outside", url: target.url }
      : { _tag: "Actions", target: target.ref }

/** The workspace such a dialog picks at first: the last one launched on, else the only one there. */
export const firstWorkspaceOf = (
  workspaces: ReadonlyArray<Workspace>,
  last: string | null,
): string | null => {
  const available = workspaces.filter((one) => one.available)
  if (last !== null && available.some((one) => one.id === last)) return last
  return available.length === 1 ? (available[0]?.id ?? null) : null
}

/**
 * The needs the dialog says in sentences above its footer: not the ones it asks with a control of
 * its own, nor the values the footer names ("Missing: …"), nor a busy target (said by the queue's
 * line of the footer, `queueStartOf`, or with a link to the run in a refusal).
 */
export const shownNeeds = (needs: ReadonlyArray<Need>, picking: boolean): ReadonlyArray<Need> =>
  needs.filter(
    (need) =>
      need._tag !== "Workspace" &&
      need._tag !== "Input" &&
      need._tag !== "Reading" &&
      need._tag !== "Busy" &&
      !(picking && need._tag === "Target" && need.kind === WORKSPACE_KIND),
  )

/**
 * The fields the form shows at once, and those it folds under `More` (`InputSpec.more`), each in
 * the order the plan gives.
 */
export const splitMore = <F extends { readonly name: string }>(
  launchable: Launchable,
  fields: ReadonlyArray<F>,
): { readonly shown: ReadonlyArray<F>; readonly more: ReadonlyArray<F> } => {
  const folded = new Set(
    launchable.inputs.filter((one) => one.more === true).map((one) => one.name),
  )
  return {
    shown: fields.filter((field) => !folded.has(field.name)),
    more: fields.filter((field) => folded.has(field.name)),
  }
}

/** One value `More` says while folded: a number the caller formats, or a text. */
export type MoreValue = number | Text

/**
 * What `More` says folded, one per field under it that has a value, in its order: a choice by its
 * label, a toggle as on or off (off when it has none), a number as itself, a list by its items.
 */
export const moreSummaryOf = (
  launchable: Launchable,
  more: ReadonlyArray<{ readonly name: string }>,
  values: Readonly<Record<string, Value>>,
): ReadonlyArray<MoreValue> =>
  more.flatMap((field): ReadonlyArray<MoreValue> => {
    const spec = launchable.inputs.find((one) => one.name === field.name)
    // A toggle with no value shows off, and says so.
    const value = spec?.type === "boolean" ? (values[field.name] ?? false) : values[field.name]
    if (spec === undefined || value === undefined || value === null || value === "") return []
    if (typeof value === "number") return [value]
    if (typeof value === "boolean") {
      return [text(value ? "more.on" : "more.off", { label: spec.label })]
    }
    if (typeof value === "string") return [spec.choiceLabels?.[value] ?? literal(value)]
    if (Array.isArray(value)) {
      const items = value.filter((item): item is string => typeof item === "string")
      return items.length === 0 ? [] : [literal(items.join(", "))]
    }
    return []
  })

/**
 * What a kind's `Preview` chose (`choose(inputs)`), merged into the draft being launched: each
 * input it names takes that value, as if I had typed it; the plan is computed again from it.
 */
export const chooseInto = <D extends { readonly inputs: Readonly<Record<string, Value>> }>(
  draft: D,
  chosen: Readonly<Record<string, Value>>,
): D => ({ ...draft, inputs: { ...draft.inputs, ...chosen } })

/** The definition a kind's `Preview` reads ("What will run"), rebuilt from what the catalog says. */
export const actionDefOf = (launchable: Launchable): ActionDef => ({
  name: launchable.subject.name,
  label: launchable.label,
  description: launchable.description,
  ...(launchable.button === undefined ? {} : { button: launchable.button }),
  inputs: launchable.inputs,
  outputs: launchable.outputs,
  ...(launchable.output === undefined ? {} : { output: launchable.output }),
  bindings: launchable.bindings,
  placement: launchable.placement,
  effects: launchable.effects,
  issues: launchable.issues,
  digest: launchable.digest,
  ...(launchable.exclusive === true ? { exclusive: true } : {}),
  ...(launchable.tools === undefined ? {} : { tools: launchable.tools }),
  ...(launchable.checks === undefined ? {} : { checks: launchable.checks }),
})

/**
 * What the dialog's footer says, and the disabled `Launch` with it: ready; what is missing, each
 * in a few words ("Instructions · a workspace to pick"); or, when the launch is blocked by more
 * than a missing value, the first reason.
 */
export type Readiness =
  | { readonly _tag: "Ready" }
  | { readonly _tag: "Missing"; readonly items: ReadonlyArray<Text> }
  | { readonly _tag: "Blocked"; readonly reason: Text }

/** The sentences above the footer, less the one the footer already says (said once). */
export const besidesFooter = (
  shown: ReadonlyArray<Text>,
  readiness: Readiness,
): ReadonlyArray<Text> =>
  readiness._tag === "Blocked"
    ? shown.filter((one) => JSON.stringify(one) !== JSON.stringify(readiness.reason))
    : shown

export const readinessOf = (
  plan: LaunchPlan,
  launchable: Launchable,
  catalog: CatalogSnapshot,
): Readiness => {
  if (plan.request !== null) return { _tag: "Ready" }
  const items: Array<Text> = []
  for (const need of plan.needs) {
    switch (need._tag) {
      case "Input":
        items.push(labelOfInput(launchable, need.name))
        break
      case "Reading":
        items.push(text("missing.reading", { input: labelOfInput(launchable, need.name) }))
        break
      case "Workspace":
        items.push(text("missing.workspace"))
        break
      case "Target":
        if (need.kind !== WORKSPACE_KIND) {
          return {
            _tag: "Blocked",
            reason: text("need.target", { kind: kindLabel(catalog, need.kind) }),
          }
        }
        items.push(text("missing.workspace"))
        break
      default: {
        const [reason] = needTexts([need], launchable, catalog)
        if (reason !== undefined) return { _tag: "Blocked", reason }
      }
    }
  }
  const unique = items.filter(
    (item, index) =>
      items.findIndex((one) => JSON.stringify(one) === JSON.stringify(item)) === index,
  )
  return unique.length === 0
    ? { _tag: "Blocked", reason: text("refused") }
    : { _tag: "Missing", items: unique }
}

/**
 * When a launch would start, as the queue sees it now: at once; after the run that holds its
 * target or its folder; around a time, at its place in Up next; or at its place, with no time to
 * tell.
 */
export type QueueStart =
  | { readonly _tag: "Now" }
  | { readonly _tag: "After"; readonly run: string; readonly folder: string | null }
  | { readonly _tag: "Around"; readonly at: number; readonly position: number }
  | { readonly _tag: "InLine"; readonly position: number }
  | { readonly _tag: "NotBefore"; readonly at: number }

/**
 * When a ready launch would start: at the time the dialog was opened with (`NotBefore`, from
 * `LaunchPrefill.start`, once it is still ahead), else as the queue sees it (`queued`).
 */
export const queueStartWith = (
  prefilled: RunStart | undefined,
  queued: QueueStart | null,
  now: number,
): QueueStart | null =>
  prefilled?._tag === "NotBefore" && prefilled.at > now
    ? { _tag: "NotBefore", at: prefilled.at }
    : queued

/** The id of the run a launch dialog imagines in the queue. */
const IMAGINED = "launch-dialog:new"

/**
 * Where a launch of mine of `launchable`, planned at `placement` on `targets`, would go in the queue
 * `view` at `now`: a run imagined where `placeOfNew` puts it (after my last), then `admit` and
 * `forecast` played on the queue with it, as the server will; held while Claude's limit is reached
 * when its kind always opens a session (`opensSession`, `opensSessionOf`). Pure.
 */
export const queueStartOf = (
  view: QueueView,
  launchable: Launchable,
  placement: PlannedPlacement,
  targets: Readonly<Record<string, ReadonlyArray<TargetRef>>>,
  now: number,
  opensSession: boolean,
): QueueStart => {
  const runs = view.state.runs
  const isStep = isStepIn(new Map(runs.map((run) => [run.id, run])))
  const queue = runs
    .filter((run) => run.status === "queued" && !isStep(run))
    .sort((a, b) => rankOf(a) - rankOf(b) || a.createdAt - b.createdAt)
  const imagined: GateRun = {
    id: IMAGINED,
    parent: null,
    kind: launchable.subject.kind,
    subject: subjectKey(launchable.subject),
    status: "queued",
    createdAt: now,
    startedAt: null,
    updatedAt: now,
    alone: false,
    claims: claimsOf(launchable, placement, targets, opensSession),
    hold: {
      since: now,
      rank: Math.max(now, ...queue.map(rankOf)) + 1,
      notBefore: null,
      approval: false,
      tries: 0,
      note: null,
      changes: [],
    },
  }
  const rank = ranksFor([...queue, imagined], [IMAGINED], placeOfNew(queue, false))?.get(IMAGINED)
  const placed: GateRun =
    rank === undefined || imagined.hold === null
      ? imagined
      : { ...imagined, hold: { ...imagined.hold, rank } }
  const state = { ...view.state, runs: [...runs, placed] }
  const { order, held } = admit(state, now)
  const reasons = held.get(IMAGINED) ?? []
  if (reasons.length === 0) return { _tag: "Now" }
  const blocker = reasons.find((reason) => reason._tag === "Target" || reason._tag === "Folder")
  if (blocker !== undefined && (blocker._tag === "Target" || blocker._tag === "Folder")) {
    return {
      _tag: "After",
      run: blocker.run,
      folder: blocker._tag === "Folder" ? blocker.folder.replace("#", " · ") : null,
    }
  }
  const byId = new Map(state.runs.map((run) => [run.id, run]))
  const roots = order.filter((id) => {
    const run = byId.get(id)
    return run !== undefined && !isStep(run)
  })
  const position = roots.indexOf(IMAGINED) + 1
  const expected = forecast(state, view.typicalMs, now).get(IMAGINED)
  return expected?._tag === "At"
    ? { _tag: "Around", at: expected.at, position }
    : { _tag: "InLine", position }
}

/** The problems of the definition, when they keep it from launching (the `Issues` need). */
export const definitionIssuesOf = (needs: ReadonlyArray<Need>): ReadonlyArray<Issue> =>
  needs.flatMap((need) => (need._tag === "Issues" ? need.issues : []))

/**
 * The needs the dialog lists above its footer, in its amber box: a folder not there, a target
 * gone… The inputs are said at their fields, the issues in a block of their own, the workspace to
 * pick in "Where".
 */
export const actionableNeeds = (needs: ReadonlyArray<Need>, picking = false): ReadonlyArray<Need> =>
  shownNeeds(needs, picking).filter((need) => need._tag !== "Issues")

/**
 * The name of what a subject launches: its action kind's label. Before the catalog is read
 * (`null`), a session's word still, another kind as it is.
 */
export const kindLabelOf = (catalog: CatalogSnapshot | null, subject: Subject): Text =>
  catalog?.actionKinds.find((one) => one.kind === subject.kind)?.label ??
  (subject.kind === SESSION_ACTION_KIND ? text("kind.session") : literal(subject.kind))

/**
 * Where a launch leads once started: the session it opened, else the page of Daive it gave
 * (`Run.page`), else its run; nowhere when the caller asked to `stay` (it shows the new session
 * where it is).
 */
export const routeAfterLaunch = (
  after: "open" | "stay" | undefined,
  run: string,
  session: string | null,
  page: string | null = null,
): string | null =>
  after === "stay"
    ? null
    : session !== null
      ? `/sessions/${session}`
      : page !== null && isDaivePage(page)
        ? page
        : `/runs/${run}`

/** The inputs whose value reads text written by others, for "Reads outside text". */
export const outsideInputsOf = (plan: LaunchPlan, launchable: Launchable): ReadonlyArray<Text> =>
  plan.inputs
    .filter((input) => input.trust === "outside" || input.trust === "team")
    .map((input) => labelOfInput(launchable, input.name))

/**
 * The inputs of a batch I type once for all, on targets of `kind`: those its binding does not
 * fill (from the target, the workspace or a value). Pure.
 */
export const typedInputsOf = (launchable: Launchable, kind: string): ReadonlySet<string> => {
  const bound = bindingFor(launchable, kind)?.inputs ?? {}
  return new Set(
    launchable.inputs.filter((input) => bound[input.name] === undefined).map((one) => one.name),
  )
}

/** What a target of a batch needs, in a few words, beyond what I type for all. */
export type BatchNeed =
  | { readonly _tag: "branch" }
  | { readonly _tag: "workspace" }
  | { readonly _tag: "unreadable" }
  | { readonly _tag: "input"; readonly input: Text }
  | { readonly _tag: "queued" }
  | { readonly _tag: "other" }

/** How a target of a batch stands, its own plan made. */
export type BatchRow =
  | { readonly _tag: "Ready" }
  | { readonly _tag: "Reading" }
  /** `why`: the need's sentence, as the plain dialog says it. */
  | { readonly _tag: "Needs"; readonly need: BatchNeed; readonly why: Text | null }

const batchNeedOf = (need: Need, launchable: Launchable): BatchNeed => {
  switch (need._tag) {
    case "Checkout":
      return { _tag: "branch" }
    case "Workspace":
    case "NoWorkspace":
      return { _tag: "workspace" }
    case "Target":
      return need.kind === WORKSPACE_KIND ? { _tag: "workspace" } : { _tag: "other" }
    case "TargetGone":
      return { _tag: "unreadable" }
    case "Input":
      return { _tag: "input", input: labelOfInput(launchable, need.name) }
    case "Busy":
      return { _tag: "queued" }
    default:
      return { _tag: "other" }
  }
}

/**
 * How one target of a batch stands, from its plan: ready; reading; or the first thing it needs
 * that is not one I type for all (`typed`), which the footer counts and `Open alone` asks. A target
 * that waits only for what I type is ready: the footer says what is missing. Pure.
 */
export const batchRowOf = (
  plan: LaunchPlan,
  launchable: Launchable,
  catalog: CatalogSnapshot,
  typed: ReadonlySet<string>,
): BatchRow => {
  if (plan.request !== null) return { _tag: "Ready" }
  const own = plan.needs.filter(
    (need) => !(need._tag === "Input" && typed.has(need.name)) && need._tag !== "Reading",
  )
  const [first] = own
  if (first === undefined) {
    return plan.needs.some((need) => need._tag === "Reading")
      ? { _tag: "Reading" }
      : { _tag: "Ready" }
  }
  return {
    _tag: "Needs",
    need: batchNeedOf(first, launchable),
    why: needTexts([first], launchable, catalog)[0] ?? null,
  }
}

/** The needs of a batch's targets, each once with how many targets have it, in first-seen order. */
export const batchNeedsOf = (
  rows: ReadonlyArray<BatchRow>,
): ReadonlyArray<{ readonly need: BatchNeed; readonly n: number }> => {
  const counted = new Map<string, { need: BatchNeed; n: number }>()
  for (const row of rows) {
    if (row._tag !== "Needs") continue
    const key = JSON.stringify(row.need)
    const known = counted.get(key)
    counted.set(key, { need: row.need, n: (known?.n ?? 0) + 1 })
  }
  return [...counted.values()]
}

/** Around when the first and the last run of a batch would start (`null`: no time to tell). */
export interface BatchStart {
  readonly first: number | null
  readonly last: number | null
}

/**
 * When a batch of mine of `launchable` would start, each run planned at its placement on its
 * targets (`planned`, in its order), as the queue `view` sees it at `now`: each imagined where
 * `placeOfNew` puts it, after the one before, then `forecast` played on the queue with them, as
 * the server will; held while Claude's limit is reached when its kind always opens a session
 * (`opensSession`). Pure.
 */
export const batchStartOf = (
  view: QueueView,
  launchable: Launchable,
  planned: ReadonlyArray<{
    readonly placement: PlannedPlacement
    readonly targets: Readonly<Record<string, ReadonlyArray<TargetRef>>>
  }>,
  now: number,
  opensSession: boolean,
): BatchStart => {
  const runs = [...view.state.runs]
  const isStep = isStepIn(new Map(runs.map((run) => [run.id, run])))
  const ids: Array<string> = []
  planned.forEach((one, index) => {
    const id = `${IMAGINED}#${index}`
    const queue = runs
      .filter((run) => run.status === "queued" && !isStep(run))
      .sort((a, b) => rankOf(a) - rankOf(b) || a.createdAt - b.createdAt)
    const imagined: GateRun = {
      id,
      parent: null,
      kind: launchable.subject.kind,
      subject: subjectKey(launchable.subject),
      status: "queued",
      createdAt: now,
      startedAt: null,
      updatedAt: now,
      alone: false,
      claims: claimsOf(launchable, one.placement, one.targets, opensSession),
      hold: {
        since: now,
        rank: Math.max(now, ...queue.map(rankOf)) + 1,
        notBefore: null,
        approval: false,
        tries: 0,
        note: null,
        changes: [],
      },
    }
    const rank = ranksFor([...queue, imagined], [id], placeOfNew(queue, false))?.get(id)
    runs.push(
      rank === undefined || imagined.hold === null
        ? imagined
        : { ...imagined, hold: { ...imagined.hold, rank } },
    )
    ids.push(id)
  })
  const expected = forecast({ ...view.state, runs }, view.typicalMs, now)
  const at = (id: string | undefined) => {
    const one = id === undefined ? undefined : expected.get(id)
    return one?._tag === "At" ? one.at : null
  }
  return { first: at(ids[0]), last: at(ids.at(-1)) }
}
