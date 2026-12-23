import {
  assignable,
  bindingFor,
  type CatalogSnapshot,
  checkValue,
  eventInputSpecs,
  type FieldType,
  type InputSpec,
  type Issue,
  isListType,
  isRequired,
  issueOf,
  issuePlace,
  issueText,
  type Launchable,
  launchableIn,
  type OperationInfo,
  parseFilter,
  parseSubjectKey,
  roleOf,
  someType,
  type Text,
  VARIABLES_HEAD,
  VariablesMessages,
  valueIssues,
} from "@daive/sdk/contracts"
import { WorkflowsMessages } from "../messages.ts"
import {
  type ActionStep,
  allSteps,
  childrenOf,
  DEFAULT_AT_ONCE,
  eventOf,
  type Given,
  isBlock,
  LIMITS,
  type Placed,
  RESERVED_IDS,
  type Step,
  unknownKeysOf,
  type WorkflowDocument,
} from "./document.ts"
import { inputSpecsOf } from "./keep.ts"
import {
  canContinue,
  grammarOf,
  type Known,
  knownAt,
  knownAtEnd,
  knownInside,
  knownRef,
  levelsOf,
  loneRef,
  type Ref,
  readsVariables,
  refsIn,
  stepsBefore,
  targetKindOf,
  waitGrammarOf,
} from "./refs.ts"

/** What every question gives besides its fields (`ask.choice`): no field takes one of these names. */
export const ANSWERED: ReadonlyArray<string> = ["ok", "error", "choice"]

/** What every step gives, beside a code's outputs: none of them takes one of these names. */
const GIVEN_BY_ALL: ReadonlyArray<string> = ["ok", "error"]

/** The kind of action whose plugin runs a step's code. */
const CODE_RUNS_BY = "script"

/** A word about a step: it blocks nothing. */
export interface Advice {
  readonly step: string
  readonly text: Text
}

/** The action a step names, listed or not; `null` when the catalog has none. */
const actionOf = (
  catalog: CatalogSnapshot,
  key: string,
): { readonly action: Launchable; readonly listed: boolean } | null => {
  const subject = parseSubjectKey(key)
  if (subject === null) return null
  const action = launchableIn(catalog, subject)
  if (action === null) return null
  return { action, listed: catalog.launchables.includes(action) }
}

const functionOf = (catalog: CatalogSnapshot, id: string): OperationInfo | null =>
  catalog.functions.find((one) => one.id === id) ?? null

/** The step ids, each with the path of its first place. */
const idsOf = (placed: ReadonlyArray<Placed>): ReadonlyMap<string, string> => {
  const ids = new Map<string, string>()
  for (const one of placed) if (!ids.has(one.step.id)) ids.set(one.step.id, one.at)
  return ids
}

const kindOfTargetType = (type: FieldType): string | null =>
  typeof type === "object" && "target" in type ? type.target : null

/**
 * Whether a value maybe empty is a problem: the step that gives it may not have run, or its output
 * is optional. A field an object may leave out is only worth a word (`adviceOf`): a workflow that
 * reads one runs, and says so on its card.
 */
const isMissing = (gives: Pick<Known, "sure" | "optional">): boolean =>
  !gives.sure && gives.optional !== true

/** Whether `given` is an object or a list I typed whole: no reference in it, no target to find. */
const isWholeValue = (type: FieldType, given: Given): boolean =>
  typeof given === "object" &&
  given !== null &&
  refsIn(given).length === 0 &&
  !someType(type, (one) => kindOfTargetType(one) !== null)

/**
 * What is wrong with the workflow `name`, each `Issue` at its place in the document
 * (`steps.1.steps.0.inputs.findings`): its `workflows.issue.*` codes. Pure: the bench shows them on
 * the cards as I type, the list shows them by file, and a workflow with any is never launched.
 */
export const issuesOf = (
  name: string,
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<Issue> => {
  const found: Array<Issue> = []
  const add = (text: Text, at: string) => found.push(issueOf(text, at))
  const text = WorkflowsMessages.text
  const placed = allSteps(document.steps)
  const ids = idsOf(placed)
  const targetKind = targetKindOf(document)

  for (const [index, id] of (document.writes ?? []).entries()) {
    if (functionOf(catalog, id)?.effect === "write") continue
    add(text("issue.notAWrite", { function: id }), `writes.${index}`)
  }
  if (document.steps.length === 0) add(text("issue.empty"), "steps")
  if (placed.length > LIMITS.steps) add(text("issue.tooMany", { max: LIMITS.steps }), "steps")

  /** What a reference is at the step `id`: known, later, or nothing. */
  const checkRef = (known: ReadonlyArray<Known>, ref: Ref, at: string): Known | null => {
    const found = knownRef(known, ref)
    if (found !== null) return found
    if (ref.head === VARIABLES_HEAD && readsVariables(document)) {
      const [name = ""] = ref.path
      if (!catalog.variables.some((one) => one.name === name)) {
        add(VariablesMessages.text("issue.unknown", { name }), at)
        return null
      }
    }
    const reached = known.some((one) => one.ref.startsWith(`${ref.head}.`))
    const later =
      !reached && ids.has(ref.head) && !(RESERVED_IDS as ReadonlyArray<string>).includes(ref.head)
    add(text(later ? "issue.refLater" : "issue.refUnknown", { ref: ref.text }), at)
    return null
  }

  /** Each reference of `given`, checked; the type it gives when it is one lone reference. */
  const checkGiven = (
    known: ReadonlyArray<Known>,
    given: Given,
    at: string,
  ): Pick<Known, "type" | "sure" | "optional"> | null => {
    const lone = typeof given === "string" ? loneRef(given) : null
    if (lone !== null) {
      const one = checkRef(known, lone, at)
      return one
    }
    const refs = refsIn(given)
    for (const ref of refs) checkRef(known, ref, at)
    return typeof given === "string" && refs.length > 0 ? { type: "text", sure: true } : null
  }

  /** The inputs of an action or a function: references, types, what is missing. */
  const checkInputs = (
    known: ReadonlyArray<Known>,
    inputs: { readonly [name: string]: Given } | undefined,
    specs: ReadonlyArray<InputSpec>,
    filled: ReadonlySet<string>,
    at: string,
  ) => {
    for (const [input, given] of Object.entries(inputs ?? {})) {
      const where = `${at}.inputs.${input}`
      const spec = specs.find((one) => one.name === input)
      const gives = checkGiven(known, given, where)
      if (spec !== undefined && isWholeValue(spec.type, given)) {
        for (const issue of valueIssues(spec.type, given)) {
          add(
            text("issue.givenWrong", {
              input: issuePlace(spec.name, issue),
              reason: issueText(issue),
            }),
            issue.at === undefined ? where : `${where}.${issue.at}`,
          )
        }
      }
      if (spec === undefined || gives === null) continue
      const lone = typeof given === "string" ? loneRef(given) : null
      const shown = lone?.text ?? input
      if (!assignable(gives.type, spec.type)) {
        add(text("issue.refType", { ref: shown, input }), where)
      } else if (isMissing(gives) && isRequired(spec) && spec.default === undefined) {
        add(text("issue.refMaybe", { ref: shown, input }), where)
      }
    }
    for (const spec of specs) {
      if (!isRequired(spec) || spec.default !== undefined) continue
      if (inputs?.[spec.name] !== undefined || filled.has(spec.name)) continue
      add(text("issue.inputMissing", { input: spec.name }), `${at}.inputs.${spec.name}`)
    }
  }

  /** The kind of the target a step names (`target`), checked; the workflow's without one. */
  const checkTarget = (
    known: ReadonlyArray<Known>,
    target: string | undefined,
    at: string,
  ): string | null => {
    if (target === undefined) return targetKind
    const gives = checkGiven(known, target, `${at}.target`)
    if (gives === null) return null
    const kind = kindOfTargetType(gives.type)
    if (kind === null) add(text("issue.refType", { ref: target, input: "target" }), `${at}.target`)
    else if (isMissing(gives)) {
      add(text("issue.refMaybe", { ref: target, input: "target" }), `${at}.target`)
    }
    return kind
  }

  /** Why the step `id` cannot take up the session of `step.session`; `null` when it can. */
  const sessionIssue = (step: ActionStep, session: string): Text | null => {
    const opener = placed.find((one) => one.step.id === session)?.step
    if (opener === undefined) return text("issue.sessionGone", { step: session })
    if (opener.kind !== "action" || !canContinue(catalog, opener.action)) {
      return text("issue.sessionNotAgent", { step: session })
    }
    const before = stepsBefore(document, step.id).find((one) => one.step.id === session)
    if (before === undefined) return text("issue.sessionLater", { step: session })
    if (before.inEach) return text("issue.sessionInEach", { step: session })
    if (opener.session !== undefined) {
      return text("issue.sessionOfAnother", { step: session, first: opener.session })
    }
    return null
  }

  /** A step that takes up a session: which one, for the same action, with a message alone. */
  const checkSession = (known: ReadonlyArray<Known>, step: ActionStep, at: string) => {
    if (step.session === undefined) {
      if (step.message !== undefined) add(text("issue.messageAlone"), `${at}.message`)
      return
    }
    const wrong = sessionIssue(step, step.session)
    if (wrong !== null) add(wrong, `${at}.session`)
    else {
      const opener = placed.find((one) => one.step.id === step.session)?.step
      if (opener?.kind === "action" && opener.action !== step.action) {
        add(
          text("issue.sessionAction", { step: step.session, action: opener.action }),
          `${at}.action`,
        )
      }
    }
    if ((step.message ?? "").trim() === "") add(text("issue.messageMissing"), `${at}.message`)
    else checkGiven(known, step.message ?? "", `${at}.message`)
    for (const key of ["target", "inputs"] as const) {
      if (step[key] === undefined) continue
      add(text("issue.sessionGiven", { key, step: step.session }), `${at}.${key}`)
    }
  }

  /** A condition with no words would hold at once, in silence: it is a problem to fix. */
  const checkCondition = (grammar: ReturnType<typeof grammarOf>, condition: string, at: string) => {
    if (condition.trim() === "") {
      add(text("issue.conditionEmpty"), at)
      return
    }
    const parsed = parseFilter(grammar, condition)
    if (parsed._tag === "Error") {
      add(text("issue.whenWrong", { reason: parsed.error.message }), at)
    }
  }

  /** The workflow's inputs, or a question's fields: a name each, not one `taken` already. */
  const checkFields = (
    specs: ReadonlyArray<Pick<InputSpec, "name" | "type" | "default">>,
    at: string,
    taken: ReadonlyArray<string> = [],
  ) => {
    specs.forEach((spec, index) => {
      if (taken.includes(spec.name)) {
        add(text("issue.fieldReserved", { name: spec.name }), `${at}.${index}.name`)
      } else if (specs.findIndex((other) => other.name === spec.name) !== index) {
        add(text("issue.fieldTaken", { name: spec.name }), `${at}.${index}.name`)
      }
      if (spec.default !== undefined && checkValue(spec.type, spec.default) !== null) {
        add(text("issue.defaultWrong", { name: spec.name }), `${at}.${index}.default`)
      }
    })
  }
  checkFields(document.inputs ?? [], "inputs")

  for (const { step, at, within } of placed) {
    if ((RESERVED_IDS as ReadonlyArray<string>).includes(step.id)) {
      add(text("issue.idReserved", { id: step.id }), `${at}.id`)
    } else if (ids.get(step.id) !== at) {
      add(text("issue.idTaken", { id: step.id }), `${at}.id`)
    }
    for (const key of unknownKeysOf(step)) {
      add(text("issue.unknownKey", { key, kind: step.kind }), `${at}.${key}`)
    }
    if (isBlock(step) && within.length >= LIMITS.nesting) {
      add(text("issue.tooDeep", { max: LIMITS.nesting }), at)
    }
    for (const child of childrenOf(step)) {
      if (child.steps.length === 0) add(text("issue.empty"), `${at}.${child.at}`)
    }
    if (step.kind === "if" && step.cases.length === 0) add(text("issue.empty"), `${at}.cases`)
    if (step.kind === "parallel" && step.branches.length === 0) {
      add(text("issue.empty"), `${at}.branches`)
    }

    const known = knownAt(document, step.id, catalog)
    switch (step.kind) {
      case "action": {
        if (step.action === `workflow:${name}`) {
          add(text("issue.cycle", { action: step.action }), `${at}.action`)
          break
        }
        const found = actionOf(catalog, step.action)
        if (found === null || !found.listed) {
          add(
            text("issue.actionGone", { action: step.action, draft: found === null ? 0 : 1 }),
            `${at}.action`,
          )
          break
        }
        checkSession(known, step, at)
        // Its target and its inputs are those of the step whose session it takes up.
        if (step.session !== undefined) break
        const kind = checkTarget(known, step.target, at)
        const binding = kind === null ? undefined : bindingFor(found.action, kind)
        if (step.target !== undefined && kind !== null && binding === undefined) {
          add(text("issue.targetKind", { action: step.action, kind }), `${at}.target`)
        }
        const filled = new Set([
          ...Object.keys(binding?.inputs ?? {}),
          ...(binding === undefined ? [] : [roleOf(binding)]),
        ])
        checkInputs(known, step.inputs, found.action.inputs, filled, at)
        break
      }
      case "function": {
        const fn = functionOf(catalog, step.function)
        if (fn === null) {
          add(text("issue.functionGone", { function: step.function }), `${at}.function`)
          break
        }
        if (step.retries !== undefined && fn.effect === "write") {
          add(text("issue.retryWrite"), `${at}.retries`)
        }
        const kind = checkTarget(known, step.target, at)
        if (fn.targetless !== true) {
          if (kind === null && step.target === undefined) {
            add(text("issue.inputMissing", { input: "target" }), `${at}.target`)
          } else if (kind !== null && kind !== "*" && kind !== fn.kind) {
            add(text("issue.targetKind", { action: step.function, kind }), `${at}.target`)
          }
        }
        checkInputs(known, step.inputs, fn.inputs, new Set(), at)
        break
      }
      case "code":
        if (step.code.every((line) => line.trim() === "")) {
          add(text("issue.codeEmpty"), `${at}.code`)
        }
        if (!catalog.actionKinds.some((one) => one.kind === CODE_RUNS_BY)) {
          add(text("issue.codeNoScripts"), `${at}.code`)
        }
        for (const [input, given] of Object.entries(step.inputs ?? {})) {
          checkGiven(known, given, `${at}.inputs.${input}`)
        }
        checkFields(step.outputs ?? [], `${at}.outputs`, GIVEN_BY_ALL)
        break
      case "event": {
        if (step.event === "") {
          add(text("issue.eventEmpty"), `${at}.event`)
          break
        }
        const event = eventOf(catalog, step.event)
        if (event === null) {
          add(text("issue.eventGone", { event: step.event }), `${at}.event`)
          break
        }
        const specs = eventInputSpecs(event)
        checkInputs(known, step.inputs, specs, new Set(), at)
        // An event is recorded with exactly its fields: one it no longer has would be refused.
        for (const input of Object.keys(step.inputs ?? {})) {
          if (specs.some((one) => one.name === input)) continue
          add(
            text("issue.eventField", { event: event.name, field: input }),
            `${at}.inputs.${input}`,
          )
        }
        break
      }
      case "ask":
        if (step.question.trim() === "") add(text("issue.questionEmpty"), `${at}.question`)
        checkGiven(known, step.question, `${at}.question`)
        checkFields(step.fields ?? [], `${at}.fields`, ANSWERED)
        if (step.show !== undefined) checkGiven(known, step.show, `${at}.show`)
        break
      case "wait": {
        const timed = step.for !== undefined
        const until = step.until !== undefined
        if (timed === until || (until && step.upTo === undefined)) {
          add(text("issue.waitNoLimit"), at)
        }
        if (step.until !== undefined) {
          if (targetKind === null) add(text("issue.waitNoTarget"), `${at}.until`)
          else checkCondition(waitGrammarOf(known), step.until, `${at}.until`)
        }
        if (step.fresh !== undefined) {
          const level = levelsOf(document.steps, step.id)?.at(-1)
          const before = level?.steps.slice(0, level.index).map((one) => one.id) ?? []
          if (!before.includes(step.fresh.since)) {
            add(text("issue.freshSince", { since: step.fresh.since }), `${at}.fresh.since`)
          }
        }
        break
      }
      case "if":
        step.cases.forEach((one, index) => {
          checkCondition(grammarOf(known), one.when, `${at}.cases.${index}.when`)
        })
        break
      case "each": {
        const lone = loneRef(step.of)
        if (lone === null) {
          add(text("issue.notAList", { ref: step.of }), `${at}.of`)
          break
        }
        const list = checkRef(known, lone, `${at}.of`)
        if (list !== null && !isListType(list.type)) {
          add(text("issue.notAList", { ref: lone.text }), `${at}.of`)
        }
        break
      }
      case "repeat":
        checkCondition(grammarOf(knownInside(document, step, catalog)), step.until, `${at}.until`)
        break
    }
  }

  const end = knownAtEnd(document, catalog)
  for (const [output, given] of Object.entries(document.outputs ?? {})) {
    if (given.trim() === "") add(text("issue.outputEmpty", { name: output }), `outputs.${output}`)
    checkGiven(end, given, `outputs.${output}`)
  }
  return found
}

/** The steps of a list and the blocks inside them, depth first. */
const flat = (steps: ReadonlyArray<Step>): ReadonlyArray<Step> =>
  steps.flatMap((step) => [step, ...childrenOf(step).flatMap((child) => flat(child.steps))])

const isWrite = (catalog: CatalogSnapshot, step: Step): boolean =>
  step.kind === "function" && functionOf(catalog, step.function)?.effect === "write"

/** Whether an action step writes files in the workflow's own folder. */
const writesHere = (catalog: CatalogSnapshot, step: Step): boolean => {
  if (step.kind !== "action") return false
  const action = actionOf(catalog, step.action)?.action
  return action !== undefined && action.effects !== "read" && action.placement._tag === "Here"
}

/**
 * What is worth a word about a workflow, by step; it blocks nothing. Several steps writing in the
 * same folder at once; a write that asks inside `each` (once per item), or right after a question
 * (twice); an exclusive workflow called for each item on the same target; a session taken up by
 * several steps at once, where all but one are refused; a
 * required input, or a target, read from a field its object may leave out.
 */
export const adviceOf = (
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<Advice> => {
  const advice: Array<Advice> = []
  const text = WorkflowsMessages.text
  const allowed = new Set(document.writes ?? [])
  const asks = (step: Step) =>
    step.kind === "function" && isWrite(catalog, step) && !allowed.has(step.function)
  /** The fields an object may leave out that `step` reads where it needs a value. */
  const optionalsOf = (step: Step) => {
    if (step.kind !== "action" && step.kind !== "function" && step.kind !== "event") return
    if (step.kind === "action" && step.session !== undefined) return
    const specs =
      (step.kind === "action"
        ? actionOf(catalog, step.action)?.action.inputs
        : inputSpecsOf(step, catalog)) ?? []
    const needed: ReadonlyArray<readonly [input: string, given: Given | undefined]> = [
      ["target", step.kind === "event" ? undefined : step.target],
      ...specs
        .filter((spec) => isRequired(spec) && spec.default === undefined)
        .map((spec) => [spec.name, step.inputs?.[spec.name]] as const),
    ]
    const known = knownAt(document, step.id, catalog)
    for (const [input, given] of needed) {
      const lone = typeof given === "string" ? loneRef(given) : null
      if (lone === null || knownRef(known, lone)?.optional !== true) continue
      advice.push({ step: step.id, text: text("advice.refOptional", { ref: lone.text, input }) })
    }
  }
  const visit = (steps: ReadonlyArray<Step>, inEach: number) => {
    steps.forEach((step, index) => {
      optionalsOf(step)
      if (step.kind === "parallel") {
        const writing = step.branches.filter((branch) =>
          flat(branch.steps).some((one) => writesHere(catalog, one)),
        )
        if (writing.length > 1) advice.push({ step: step.id, text: text("advice.sameFolder") })
      }
      if (step.kind === "each" && (step.atOnce ?? DEFAULT_AT_ONCE) > 1) {
        if (flat(step.steps).some((one) => writesHere(catalog, one))) {
          advice.push({ step: step.id, text: text("advice.sameFolder") })
        }
      }
      if (asks(step) && inEach > 0) {
        advice.push({ step: step.id, text: text("advice.writeInEach") })
      }
      const next = steps[index + 1]
      if (step.kind === "ask" && next !== undefined && asks(next)) {
        advice.push({ step: step.id, text: text("advice.askedTwice") })
      }
      if (step.kind === "each" && (step.atOnce ?? DEFAULT_AT_ONCE) > 1) {
        for (const one of flat(step.steps)) {
          if (one.kind !== "action" || one.target !== undefined) continue
          const action = actionOf(catalog, one.action)?.action
          if (action?.subject.kind === "workflow" && action.exclusive === true) {
            advice.push({ step: one.id, text: text("advice.exclusive") })
          }
        }
      }
      // What takes up, inside this block, a session opened before it: one message at a time.
      if (step.kind === "parallel" || step.kind === "each") {
        const inside = childrenOf(step).map((child) => flat(child.steps))
        const here = new Set(inside.flat().map((one) => one.id))
        const taken = inside.map((steps) =>
          steps.filter((one) => one.kind === "action" && !here.has(one.session ?? one.id)),
        )
        const several = step.kind === "each" && (step.atOnce ?? DEFAULT_AT_ONCE) > 1
        for (const [index, steps] of taken.entries()) {
          for (const one of steps) {
            const session = (one as ActionStep).session
            const elsewhere = taken.some(
              (others, at) =>
                at !== index && others.some((it) => (it as ActionStep).session === session),
            )
            if (several || elsewhere) {
              advice.push({
                step: one.id,
                text: text("advice.sessionAtOnce", { step: session ?? "" }),
              })
            }
          }
        }
      }
      for (const child of childrenOf(step)) {
        visit(child.steps, inEach + (step.kind === "each" ? 1 : 0))
      }
    })
  }
  visit(document.steps, 0)
  return advice
}
