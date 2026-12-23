import {
  type Binding,
  type ButtonFile,
  bindingsFollowing,
  bindingsWithStage,
  CHECKS_AT_MOST,
  type CheckSpec,
  canonicalJson,
  guessSource,
  type InputSpec,
  type Issue,
  isRestricted,
  issueOf,
  literal,
  nameChanges,
  type OutputForm,
  type OutputSpec,
  type PlacementRule,
  placementFollowing,
  recommendable,
  recommendsAnywhere,
  type TargetKindInfo,
  type Text,
  type Value,
  withButtonFile,
} from "@daive/sdk/contracts"
import { AgentMessages } from "../../messages.ts"
import {
  type AgentDocument,
  type AgentOutputForm,
  type Autonomy,
  DEFAULT_AUTONOMY,
  emptyDocument,
  nameOf,
  SUBSCRIPTION_LIMITS,
  type Subscription,
} from "../../shared/document.ts"
import {
  type AgentEnvironment,
  agentIssues,
  environmentIssues,
  placeholder,
  placeholdersOf,
} from "../../shared/issues.ts"

/**
 * What the editor holds: the document as the person changes it, the one it started from, and
 * whether the key still follows the title (a new agent's key is made from its title until the
 * person types one).
 */
export interface Draft {
  readonly document: AgentDocument
  /** What is on disk (or the template): "Discard my changes" goes back to it. */
  readonly saved: AgentDocument
  /** The agent's name on disk; `null` for a new one. */
  readonly previous: string | null
  /** The digest of the file the editor read; `null` for a new one never written. */
  readonly base: string | null
  readonly keyFollowsLabel: boolean
}

const follows = (document: AgentDocument) =>
  document.name === "" || document.name === nameOf(document.label)

export const draftOfNew = (document: AgentDocument = emptyDocument()): Draft => ({
  document,
  saved: document,
  previous: null,
  base: null,
  keyFollowsLabel: follows(document),
})

/**
 * A draft on disk, as its `agent.json` says now: new (no name on disk yet), its base the file's
 * digest, its key following its title while they agree.
 */
export const draftOfFile = (document: AgentDocument, digest: string): Draft => ({
  document,
  saved: document,
  previous: null,
  base: digest,
  keyFollowsLabel: follows(document),
})

/** An agent of mine as its file says it: renaming it is a choice, never a side effect of its title. */
export const draftOfSaved = (document: AgentDocument, digest: string): Draft => ({
  document,
  saved: document,
  previous: document.name,
  base: digest,
  keyFollowsLabel: false,
})

/** A document as plain JSON, `undefined` keys gone, for comparison. */
const jsonOf = (document: AgentDocument): Value => JSON.parse(JSON.stringify(document))

/** Whether two documents say the same. */
export const sameDocument = (a: AgentDocument, b: AgentDocument): boolean =>
  canonicalJson(jsonOf(a)) === canonicalJson(jsonOf(b))

/** Whether the person changed something since it was read. */
export const isDirty = (draft: Draft): boolean => !sameDocument(draft.document, draft.saved)

const withDocument = (draft: Draft, document: AgentDocument): Draft => ({ ...draft, document })

/**
 * Its output, as the shared `OutputEditor` gives it: no key for none, none for no field. An agent
 * file takes the `fields` and `text` forms only: another form is not kept.
 */
export const setOutput = (
  draft: Draft,
  form: OutputForm | undefined,
  outputs: ReadonlyArray<OutputSpec>,
): Draft => {
  const { output: _output, outputs: _outputs, ...rest } = draft.document
  const kept: AgentOutputForm | undefined =
    form?.form === "fields"
      ? { form: "fields" }
      : form?.form === "text"
        ? { form: "text" }
        : undefined
  return withDocument(draft, {
    ...rest,
    ...(outputs.length === 0 ? {} : { outputs }),
    ...(kept === undefined ? {} : { output: kept }),
  })
}

/** Its title; the key follows it while the person has not typed one. */
export const setLabel = (draft: Draft, label: string): Draft => ({
  ...draft,
  document: {
    ...draft.document,
    label,
    ...(draft.keyFollowsLabel ? { name: nameOf(label) } : {}),
  },
})

/**
 * Its key, as typed: lower case, spaces become dashes. From then on it no longer follows the
 * title; emptied on a new agent, it follows it again.
 */
export const setName = (draft: Draft, typed: string): Draft => {
  const name = typed.toLowerCase().replace(/\s/g, "-")
  if (name === "" && draft.previous === null)
    return {
      ...draft,
      document: { ...draft.document, name: nameOf(draft.document.label) },
      keyFollowsLabel: true,
    }
  return { ...draft, document: { ...draft.document, name }, keyFollowsLabel: false }
}

/** What it does, or its instructions. */
export const setField = <K extends "description" | "instructions">(
  draft: Draft,
  key: K,
  value: AgentDocument[K],
): Draft => withDocument(draft, { ...draft.document, [key]: value })

/**
 * Its model: `undefined` for Claude Code's default (no key), `""` for "Other" before an id is
 * typed (an issue until it is), an alias or a full id otherwise.
 */
export const setModel = (draft: Draft, model: string | undefined): Draft => {
  const { model: _, ...rest } = draft.document
  return withDocument(draft, model === undefined ? rest : { ...rest, model })
}

/** Its next-step button, as typed; gone from the file when it says nothing. */
export const setButton = (draft: Draft, button: ButtonFile): Draft =>
  withDocument(draft, withButtonFile(draft.document, button))

export const setEffort = (draft: Draft, effort: AgentDocument["effort"] | null): Draft => {
  const { effort: _, ...rest } = draft.document
  return withDocument(draft, effort === null || effort === undefined ? rest : { ...rest, effort })
}

/** `text` with `{{ name }}` put at `[start, end)`; the caret goes after it. */
export const insertAt = (
  text: string,
  start: number,
  end: number,
  name: string,
): { readonly text: string; readonly caret: number } => {
  const inserted = placeholder(name)
  return {
    text: `${text.slice(0, start)}${inserted}${text.slice(end)}`,
    caret: start + inserted.length,
  }
}

/** Turns the stage `stage` of `kind` on or off in "Recommendation", in the kind's order. */
export const toggleStage = (
  draft: Draft,
  kind: string,
  stage: string,
  order: ReadonlyArray<string> = [],
): Draft =>
  withDocument(draft, {
    ...draft.document,
    bindings: bindingsWithStage(draft.document.bindings, kind, stage, order),
  })

export const setAutonomy = (draft: Draft, autonomy: Autonomy): Draft =>
  withDocument(draft, { ...draft.document, autonomy })

export const autonomyOf = (document: AgentDocument): Autonomy =>
  document.autonomy ?? DEFAULT_AUTONOMY

/** The turn limit, as typed: empty for none, a number otherwise (checked by `agentIssues`). */
export const setTurns = (draft: Draft, typed: string): Draft => {
  const { limits: _, ...rest } = draft.document
  const trimmed = typed.trim()
  if (trimmed === "") return withDocument(draft, rest)
  return withDocument(draft, { ...rest, limits: { turns: Number(trimmed) } })
}

export type PlacementChoice = PlacementRule["_tag"]

export const placementOf = (document: AgentDocument): PlacementRule =>
  document.placement ?? { _tag: "Here" }

/** The placement chosen; an isolated copy is named after `name` (an input), or the agent. */
export const setPlacement = (draft: Draft, choice: PlacementChoice, name?: string): Draft => {
  const placement: PlacementRule =
    choice === "Isolated"
      ? name === undefined || name === ""
        ? { _tag: "Isolated" }
        : { _tag: "Isolated", name }
      : choice === "TargetBranch"
        ? { _tag: "TargetBranch" }
        : { _tag: "Here" }
  return withDocument(draft, { ...draft.document, placement })
}

export const setEffects = (draft: Draft, effects: NonNullable<AgentDocument["effects"]>): Draft =>
  withDocument(draft, { ...draft.document, effects })

/** The operations and offered tools its sessions get; no key for none. */
export const setTools = (draft: Draft, tools: ReadonlyArray<string>): Draft => {
  const { tools: _, ...rest } = draft.document
  return withDocument(draft, tools.length === 0 ? rest : { ...rest, tools })
}

/** The draft with these bindings (the shared `BindingsEditor` gives them whole). */
export const withBindings = (draft: Draft, bindings: ReadonlyArray<Binding>): Draft =>
  withDocument(draft, { ...draft.document, bindings })

// ── Inputs ──────────────────────────────────────────────────────────────────────────────────

/** What an input's name may be (`InputName`): lower case, digits, `_`, a letter first. */
const INPUT_NAME = /^[a-z][a-z0-9_]{0,39}$/

/** Why a name typed in "Add" cannot be added; `null` when it can (or nothing is typed). */
export type NameProblem = "invalid" | "exists" | "reserved"

export const inputNameProblem = (
  candidate: string,
  inputs: ReadonlyArray<InputSpec>,
): NameProblem | null => {
  if (candidate === "") return null
  if (candidate.startsWith("daive_")) return "reserved"
  if (!INPUT_NAME.test(candidate)) return "invalid"
  return inputs.some((one) => one.name === candidate) ? "exists" : null
}

/** An input's name as typed in "Add": lower case, spaces become `_`. */
export const typedInputName = (typed: string): string => typed.toLowerCase().replace(/\s/g, "_")

/** The label a new input takes from its name: `failed_jobs` gives "Failed jobs". */
export const labelOfName = (name: string): string => {
  const words = name.replaceAll("_", " ").trim()
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** The type a new input takes from its name: long text for jobs, descriptions and threads. */
export const typeOfName = (name: string): InputSpec["type"] =>
  /(^|_)(jobs|description|threads)$/.test(name)
    ? "markdown"
    : /(^|_)branch$/.test(name)
      ? "branch"
      : "string"

/** How many times the instructions use each placeholder, by name. */
export const usageOf = (document: AgentDocument): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>()
  for (const match of document.instructions.matchAll(/\{\{\s*([^{}\s]*)\s*\}\}/g)) {
    const name = match[1] ?? ""
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return counts
}

/** The placeholders the instructions use and that no input declares, which one click declares. */
export const undeclaredOf = (document: AgentDocument): ReadonlyArray<string> =>
  placeholdersOf(document.instructions).filter(
    (name) => name !== "" && inputNameProblem(name, document.inputs) === null,
  )

/**
 * Declares the inputs `names` (each new, label and type from its name) and guesses, on every kind
 * the agent plugs onto, which field of the target fills each.
 */
export const declareInputs = (
  draft: Draft,
  names: ReadonlyArray<string>,
  kinds: ReadonlyArray<TargetKindInfo>,
  /** A label in the reader's words: an input a target fills is labelled after that field. */
  words?: (text: Text) => string,
): Draft => {
  const fresh = [...new Set(names)].filter(
    (name) => !draft.document.inputs.some((one) => one.name === name),
  )
  if (fresh.length === 0) return draft
  const added = fresh.map(
    (name): InputSpec => ({ name, type: typeOfName(name), label: literal(labelOfName(name)) }),
  )
  const bindings = draft.document.bindings.map((binding): Binding => {
    const info = kinds.find((one) => one.kind === binding.kind)
    if (info === undefined) return binding
    const guessed = Object.fromEntries(
      added.flatMap((input) => {
        const source = guessSource(info, input)
        return source === undefined ? [] : [[input.name, source] as const]
      }),
    )
    return Object.keys(guessed).length === 0
      ? binding
      : { ...binding, inputs: { ...(binding.inputs ?? {}), ...guessed } }
  })
  // Filled by a field of a target, an input is named after it ("Source branch"), or after the
  // kind when the target itself fills it ("Merge request"), rather than its id ("Mr").
  const labelled = added.map((input): InputSpec => {
    if (words === undefined) return input
    for (const binding of bindings) {
      const source = binding.inputs?.[input.name]
      const info = kinds.find((one) => one.kind === binding.kind)
      if (source?.from !== "target" || info === undefined) continue
      const label =
        source.field === undefined
          ? info.label
          : info.fields.find((one) => one.name === source.field)?.label
      if (label !== undefined) return { ...input, label: literal(words(label)) }
    }
    return input
  })
  return withDocument(draft, {
    ...draft.document,
    inputs: [...draft.document.inputs, ...labelled],
    bindings,
  })
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Its inputs, as the shared `SpecsEditor` gives them. A new name is carried into the
 * instructions' placeholders, the bindings that fill it and the placement named after it, so that
 * renaming never breaks what used it; what filled an input that is gone goes with it.
 */
export const setInputs = (draft: Draft, inputs: ReadonlyArray<InputSpec>): Draft => {
  const { instructions, bindings, placement } = draft.document
  const changes = nameChanges(draft.document.inputs, inputs)
  return withDocument(draft, {
    ...draft.document,
    inputs,
    instructions: changes.renamed.reduce(
      (now, { from, to }) =>
        now.replace(new RegExp(`\\{\\{\\s*${escapeRegExp(from)}\\s*\\}\\}`, "g"), placeholder(to)),
      instructions,
    ),
    bindings: bindingsFollowing(bindings, changes),
    ...(placement === undefined ? {} : { placement: placementFollowing(placement, changes) }),
  })
}

/** Whether a binding fills the input `name` from its target or workspace. */
export const isFilledByTarget = (document: AgentDocument, name: string): boolean =>
  document.bindings.some((binding) => binding.inputs?.[name] !== undefined)

// ── Checks ─────────────────────────────────────────────────────────────────────────────────

/** Its checks as the section shows them: none without the key. */
export const checksOf = (document: AgentDocument): ReadonlyArray<CheckSpec> =>
  document.checks?.commands ?? []

/** Whether a failed check gives the work back once: `true` without the key. */
export const repairsOf = (document: AgentDocument): boolean => document.checks?.repair !== false

/**
 * The draft with these commands, in this order; the key `checks` goes when the list is empty, and
 * `repair` is written only when it is off.
 */
export const setChecks = (
  draft: Draft,
  commands: ReadonlyArray<CheckSpec>,
  repair: boolean = repairsOf(draft.document),
): Draft => {
  const { checks: _, ...rest } = draft.document
  if (commands.length === 0) return withDocument(draft, rest)
  return withDocument(draft, {
    ...rest,
    checks: { commands, ...(repair ? {} : { repair: false }) },
  })
}

/** The names a new check takes, in order, the first that is free. */
const CHECK_NAMES = ["test", "types", "lint", "build"] as const

/** A free name for a new check: `test`, `types`, `lint`, `build`, then `check-2`, `check-3`… */
export const newCheckName = (commands: ReadonlyArray<CheckSpec>): string => {
  const taken = new Set(commands.map((one) => one.name))
  const named = CHECK_NAMES.find((name) => !taken.has(name))
  if (named !== undefined) return named
  let n = 2
  while (taken.has(`check-${n}`)) n += 1
  return `check-${n}`
}

/** Adds a check, named and without a command yet; nothing past `CHECKS_AT_MOST`. */
export const addCheck = (draft: Draft): Draft => {
  const commands = checksOf(draft.document)
  if (commands.length >= CHECKS_AT_MOST) return draft
  return setChecks(draft, [...commands, { name: newCheckName(commands), run: "" }])
}

/** A check's name as typed: lower case, spaces become dashes. */
export const typedCheckName = (typed: string): string => typed.toLowerCase().replace(/\s/g, "-")

/**
 * Changes the check at `index`. A `timeout` typed empty goes from the file (the default applies);
 * otherwise it is a number, checked by `checksIssues`.
 */
export const updateCheck = (
  draft: Draft,
  index: number,
  change: { readonly name?: string; readonly run?: string; readonly timeout?: string },
): Draft => {
  const commands = checksOf(draft.document)
  const before = commands[index]
  if (before === undefined) return draft
  const { timeout: _, ...base } = before
  const timeout =
    change.timeout === undefined
      ? before.timeout
      : change.timeout.trim() === ""
        ? undefined
        : Number(change.timeout.trim())
  const after: CheckSpec = {
    ...base,
    ...(change.name === undefined ? {} : { name: change.name }),
    ...(change.run === undefined ? {} : { run: change.run }),
    ...(timeout === undefined ? {} : { timeout }),
  }
  return setChecks(
    draft,
    commands.map((one, at) => (at === index ? after : one)),
  )
}

/** Removes the check at `index`: the key goes with the last one. */
export const removeCheck = (draft: Draft, index: number): Draft =>
  setChecks(
    draft,
    checksOf(draft.document).filter((_, at) => at !== index),
  )

/** The checks put in the order `order` gives, by their places now (`[1, 0]` swaps two). */
export const reorderChecks = (draft: Draft, order: ReadonlyArray<number>): Draft => {
  const commands = checksOf(draft.document)
  const next = order.flatMap((at) => {
    const one = commands[at]
    return one === undefined ? [] : [one]
  })
  if (next.length !== commands.length) return draft
  return setChecks(draft, next)
}

/** Turns "Give the work back once" on or off; nothing without a check. */
export const setRepair = (draft: Draft, repair: boolean): Draft =>
  checksOf(draft.document).length === 0 ? draft : setChecks(draft, checksOf(draft.document), repair)

// ── Subscriptions ──────────────────────────────────────────────────────────────────────────

/** What the agent listens to, as the editor holds it. */
export const subscriptionsOf = (document: AgentDocument): ReadonlyArray<Subscription> =>
  document.subscriptions ?? []

/** `subscriptions` as the file keeps them: the key goes with the last one. */
const setSubscriptions = (draft: Draft, subscriptions: ReadonlyArray<Subscription>): Draft => {
  const { subscriptions: _, ...rest } = draft.document
  return withDocument(draft, subscriptions.length === 0 ? rest : { ...rest, subscriptions })
}

/**
 * A new subscription to `on` (the first event the agent may listen to, `""` when none is known),
 * with nothing said yet; none past `SUBSCRIPTION_LIMITS.perAgent`.
 */
export const addSubscription = (draft: Draft, on: string): Draft => {
  const all = subscriptionsOf(draft.document)
  if (all.length >= SUBSCRIPTION_LIMITS.perAgent) return draft
  return setSubscriptions(draft, [...all, { on, say: "" }])
}

/**
 * Changes the subscription at `index`: `where` or `offer` set to `""` go from the file (every event
 * passes; it offers no agent).
 */
export const updateSubscription = (
  draft: Draft,
  index: number,
  change: {
    readonly on?: string
    readonly where?: string
    readonly say?: string
    readonly offer?: string
  },
): Draft => {
  const all = subscriptionsOf(draft.document)
  const before = all[index]
  if (before === undefined) return draft
  const { where: _where, offer: _offer, ...base } = before
  const where = change.where ?? before.where ?? ""
  const offer = change.offer ?? before.offer ?? ""
  const next: Subscription = {
    ...base,
    ...(change.on === undefined ? {} : { on: change.on }),
    ...(change.say === undefined ? {} : { say: change.say }),
    ...(where.trim() === "" ? {} : { where }),
    ...(offer === "" ? {} : { offer }),
  }
  return setSubscriptions(
    draft,
    all.map((one, at) => (at === index ? next : one)),
  )
}

export const removeSubscription = (draft: Draft, index: number): Draft =>
  setSubscriptions(
    draft,
    subscriptionsOf(draft.document).filter((_, at) => at !== index),
  )

// ── Sections, issues and the outline ───────────────────────────────────────────────────────

/** The sections of the editor, in the order of the page. */
export const SECTIONS = [
  "identity",
  "inputs",
  "targets",
  "recommend",
  "placement",
  "instructions",
  "output",
  "checks",
  "events",
  "model",
  "autonomy",
  "tools",
  "limits",
] as const
export type SectionId = (typeof SECTIONS)[number]

/** The sections a name and instructions need: "to fill" while empty. */
export const REQUIRED: ReadonlySet<SectionId> = new Set(["identity", "instructions"])

/**
 * The steps the editor shows them in, one at a time, in the order of `SECTIONS`; the last one,
 * `review`, holds none: it sums up.
 */
export const STEPS = {
  identity: ["identity"],
  launch: ["inputs", "targets", "recommend", "placement"],
  instructions: ["instructions"],
  result: ["output", "checks"],
  session: ["events", "model"],
  rights: ["autonomy", "tools", "limits"],
  review: [],
} as const satisfies Record<string, ReadonlyArray<SectionId>>
export type StepId = keyof typeof STEPS

export const STEP_IDS = [
  "identity",
  "launch",
  "instructions",
  "result",
  "session",
  "rights",
  "review",
] as const satisfies ReadonlyArray<StepId>

/** The step `section` is in. */
export const stepOf = (section: SectionId): StepId =>
  STEP_IDS.find((step) => STEPS[step].some((one) => one === section)) ?? "identity"

/** The id of a section's card on the page. */
export const sectionAnchor = (section: SectionId): string => `agent-${section}`

/** The section an issue's path lies in (`inputs.2.name` gives `inputs`). */
export const sectionOfPath = (at: string | undefined): SectionId => {
  const parts = (at ?? "").split(".")
  switch (parts[0]) {
    case "inputs":
      return "inputs"
    case "workspaces":
    case "inMenus":
      return "targets"
    case "bindings":
      return parts[2] === "recommendAt" ||
        parts[2] === "recommendIn" ||
        parts[2] === "recommendWhen"
        ? "recommend"
        : "targets"
    case "placement":
      return "placement"
    case "instructions":
      return "instructions"
    case "model":
    case "effort":
      return "model"
    case "autonomy":
      return "autonomy"
    case "tools":
      return "tools"
    case "output":
    case "outputs":
      return "output"
    case "checks":
      return "checks"
    case "subscriptions":
      return "events"
    case "limits":
    case "effects":
      return "limits"
    default:
      return "identity"
  }
}

type Json = Record<string, Value>

/**
 * The sections where `proposed` differs from `current`, in the page's order: what a proposal of
 * the author changes ("Changes: Instructions, Model and effort."). The recommendation's stages,
 * views and filters count apart from the targets themselves.
 */
export const changedSections = (
  current: AgentDocument,
  proposed: AgentDocument,
): ReadonlyArray<SectionId> => {
  const before = jsonOf(current) as Json
  const after = jsonOf(proposed) as Json
  const changed = new Set<SectionId>()
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (canonicalJson(before[key] ?? null) === canonicalJson(after[key] ?? null)) continue
    if (key !== "bindings") {
      changed.add(sectionOfPath(key))
      continue
    }
    const list = (value: Value | undefined) => (value ?? []) as ReadonlyArray<Json>
    const stripped = (value: Value | undefined) =>
      canonicalJson(
        list(value).map(({ recommendAt: _, recommendIn: __, recommendWhen: ___, ...rest }) => rest),
      )
    const stages = (value: Value | undefined) =>
      canonicalJson(
        list(value).map((one) => [
          one.recommendAt ?? null,
          one.recommendIn ?? null,
          one.recommendWhen ?? null,
        ]),
      )
    if (stripped(before[key]) !== stripped(after[key])) changed.add("targets")
    if (stages(before[key]) !== stages(after[key])) changed.add("recommend")
  }
  return SECTIONS.filter((section) => changed.has(section))
}

/**
 * The sections the page shows: "Recommendation" only when a kind it plugs onto has stages, views
 * or filters (`recommendable`).
 */
export const sectionsShown = (
  document: AgentDocument,
  kinds: ReadonlyArray<TargetKindInfo>,
): ReadonlyArray<SectionId> => {
  const staged = document.bindings.some((binding) => recommendable(binding, kinds))
  return SECTIONS.filter((section) => section !== "recommend" || staged)
}

/** Whether a section holds something (the outline's check). */
export const isFilled = (document: AgentDocument, section: SectionId): boolean => {
  switch (section) {
    case "identity":
      return document.label.trim() !== "" && document.name.trim() !== ""
    case "inputs":
      return document.inputs.length > 0
    case "targets":
      return document.bindings.length > 0 || isRestricted(document)
    case "recommend":
      return document.bindings.some(recommendsAnywhere)
    case "placement":
      return document.placement !== undefined
        ? document.placement._tag !== "Here" || document.bindings.length > 0
        : document.bindings.length > 0
    case "instructions":
      return document.instructions.trim() !== ""
    case "model":
      return document.model !== undefined || document.effort !== undefined
    case "autonomy":
      return true
    case "tools":
      return (document.tools?.length ?? 0) > 0
    case "output":
      return document.output !== undefined
    case "checks":
      return checksOf(document).length > 0
    case "events":
      return subscriptionsOf(document).length > 0
    case "limits":
      return document.limits?.turns !== undefined || document.effects !== undefined
  }
}

/** How many issues each section has. */
export const countBySection = (issues: ReadonlyArray<Issue>): ReadonlyMap<SectionId, number> => {
  const counts = new Map<SectionId, number>()
  for (const issue of issues) {
    const section = sectionOfPath(issue.at)
    counts.set(section, (counts.get(section) ?? 0) + 1)
  }
  return counts
}

/** The field an issue is shown under: the first segment of its path (`inputs.2.name` gives `inputs`). */
export const fieldOf = (issue: Issue): string => (issue.at ?? "").split(".")[0] ?? ""

/**
 * The element an issue points at, as precisely as the page has one: an input's or an output's row
 * (`inputs.2`), a check's own field (`checks.commands.1.run`), else its field (`instructions`). A key of `data-field` on the page.
 */
export const anchorOf = (issue: Issue): string => {
  const at = issue.at ?? ""
  const row = /^(inputs|outputs)\.\d+(?=\.|$)/.exec(at)
  if (row !== null) return row[0]
  if (/^checks\.commands\.\d+\.(name|run|timeout)$/.test(at)) return at
  const field = fieldOf(issue)
  return field === "" ? "label" : field === "effort" ? "model" : field
}

/** Issues grouped by the key of the element they are shown under (`anchorOf`). */
export const issuesByAnchor = (
  issues: ReadonlyArray<Issue>,
): ReadonlyMap<string, ReadonlyArray<Issue>> => {
  const map = new Map<string, Array<Issue>>()
  for (const issue of issues) {
    const key = anchorOf(issue)
    map.set(key, [...(map.get(key) ?? []), issue])
  }
  return map
}

/** The first issue in the order of the page, where a save with issues takes the person. */
export const firstIssue = (issues: ReadonlyArray<Issue>): Issue | null => {
  // "Identity" shows its title first, then what it does, then its key.
  const within = (issue: Issue) => ["label", "description", "name"].indexOf(fieldOf(issue))
  const rank = (issue: Issue) => SECTIONS.indexOf(sectionOfPath(issue.at)) * 10 + within(issue)
  return issues.toSorted((a, b) => rank(a) - rank(b))[0] ?? null
}

/**
 * The issues the page shows now: an existing agent's all at once; a new one's once their field is
 * touched, all of them after a first save.
 */
export const shownIssues = (
  issues: ReadonlyArray<Issue>,
  options: {
    readonly isNew: boolean
    readonly showAll: boolean
    readonly touched: ReadonlyArray<string>
  },
): ReadonlyArray<Issue> =>
  !options.isNew || options.showAll
    ? issues
    : issues.filter(
        (issue) =>
          options.touched.includes(fieldOf(issue)) || options.touched.includes(issue.at ?? ""),
      )

const NAME_EMPTY = `${AgentMessages.namespace}.issue.nameEmpty`

/**
 * What the editor checks as the person types.
 * - `blocking`: the document's own issues (`agentIssues`) and a key another agent has: no save
 *   while there is one. While the key follows an empty title, the title's issue says it all.
 * - `environment`: what depends on the plugins of the project (a kind, an operation, a field, a
 *   stage): shown, never in the way of a save.
 */
export const editorIssues = (
  draft: Draft,
  catalog: AgentEnvironment,
  taken: ReadonlySet<string> = new Set(),
): { readonly blocking: ReadonlyArray<Issue>; readonly environment: ReadonlyArray<Issue> } => {
  const document = draft.document
  const own = agentIssues(document).filter(
    (issue) =>
      !(draft.keyFollowsLabel && document.label.trim() === "" && issue.code === NAME_EMPTY),
  )
  const nameTaken =
    document.name !== "" && taken.has(document.name)
      ? [issueOf(AgentMessages.text("issue.nameTaken", { name: document.name }), "name")]
      : []
  return {
    blocking: [...own, ...nameTaken],
    environment: environmentIssues(document, catalog),
  }
}

/** Words and characters of the instructions ("42 words · 260 characters"). */
export const countsOf = (text: string) => ({
  words: text.trim() === "" ? 0 : text.trim().split(/\s+/).length,
  characters: text.length,
})

/**
 * What a copy of an agent gives: its key and title marked as a copy, then free to change. Never
 * saved over the original: it has no `previous`.
 */
export const duplicateOf = (
  document: AgentDocument,
  copyLabel: string,
  taken: ReadonlySet<string>,
): Draft => {
  let name = `${document.name}-copy`.slice(0, 64)
  let n = 2
  while (taken.has(name)) {
    name = `${document.name}-copy-${n}`.slice(0, 64)
    n += 1
  }
  return draftOfNew({ ...document, name, label: copyLabel })
}
