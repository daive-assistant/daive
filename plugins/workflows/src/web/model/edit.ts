import { VARIABLES_HEAD } from "@daive/sdk/contracts"
import {
  allSteps,
  type BlockStep,
  isBlock,
  RESERVED_IDS,
  type Step,
  type StepKind,
  type WorkflowDocument,
} from "../../shared/document.ts"
import { renameStep } from "../../shared/refs.ts"

/**
 * The bench's edits, each a pure function from a document to the next: insert a step after
 * another, remove one, move one a place earlier or later (into a block or out of it), wrap one in
 * a block. Ids stay unique; what an edit cannot do gives the document as it was. The history of
 * undo and redo is a list of documents.
 */

/**
 * A list of steps of the document: the workflow's own (`block: null`), or a part of a block: the
 * case `part` of an `if` (`cases.length`: its `otherwise`), the branch `part` of a `parallel`, the
 * steps of an `each` or a `repeat` (`part: 0`).
 */
export interface Slot {
  readonly block: string | null
  readonly part: number
}

export const ROOT: Slot = { block: null, part: 0 }

/** The parts of a block, in order: where steps go in it. */
export const partsOf = (step: BlockStep): ReadonlyArray<number> => {
  switch (step.kind) {
    case "if":
      return [
        ...step.cases.map((_, index) => index),
        ...(step.otherwise === undefined ? [] : [step.cases.length]),
      ]
    case "parallel":
      return step.branches.map((_, index) => index)
    case "each":
    case "repeat":
      return [0]
  }
}

/** The steps of the part `part` of a block; `null` when it has no such part. */
const stepsOfPart = (step: BlockStep, part: number): ReadonlyArray<Step> | null => {
  switch (step.kind) {
    case "if":
      if (part === step.cases.length) return step.otherwise ?? null
      return step.cases[part]?.steps ?? null
    case "parallel":
      return step.branches[part]?.steps ?? null
    case "each":
    case "repeat":
      return part === 0 ? step.steps : null
  }
}

/** The block with its part `part` made `steps`. */
const withPart = (step: BlockStep, part: number, steps: ReadonlyArray<Step>): BlockStep => {
  switch (step.kind) {
    case "if":
      return part === step.cases.length
        ? { ...step, otherwise: steps }
        : {
            ...step,
            cases: step.cases.map((one, index) => (index === part ? { ...one, steps } : one)),
          }
    case "parallel":
      return {
        ...step,
        branches: step.branches.map((one, index) => (index === part ? { ...one, steps } : one)),
      }
    case "each":
    case "repeat":
      return { ...step, steps }
  }
}

/** Every step's list changed by `change` (depth first: a block's parts before the block). */
const mapLists = (
  steps: ReadonlyArray<Step>,
  slot: Slot,
  change: (steps: ReadonlyArray<Step>, slot: Slot) => ReadonlyArray<Step>,
): ReadonlyArray<Step> =>
  change(
    steps.map((step): Step => {
      if (!isBlock(step)) return step
      let block: BlockStep = step
      for (const part of partsOf(step)) {
        const inner = stepsOfPart(block, part) ?? []
        block = withPart(block, part, mapLists(inner, { block: step.id, part }, change))
      }
      return block
    }),
    slot,
  )

const sameSlot = (a: Slot, b: Slot) => a.block === b.block && a.part === b.part

/** The document with the list at `slot` changed by `change`. */
const changeSlot = (
  document: WorkflowDocument,
  slot: Slot,
  change: (steps: ReadonlyArray<Step>) => ReadonlyArray<Step>,
): WorkflowDocument => ({
  ...document,
  steps: mapLists(document.steps, ROOT, (steps, here) =>
    sameSlot(here, slot) ? change(steps) : steps,
  ),
})

/** The list at `slot`; `null` when there is none. */
export const stepsAt = (document: WorkflowDocument, slot: Slot): ReadonlyArray<Step> | null => {
  if (slot.block === null) return document.steps
  const found = allSteps(document.steps).find(({ step }) => step.id === slot.block)?.step
  return found === undefined || !isBlock(found) ? null : stepsOfPart(found, slot.part)
}

/** Where the step `id` is: its list and its index there; `null` when there is none. */
export const locate = (
  document: WorkflowDocument,
  id: string,
): { readonly slot: Slot; readonly index: number } | null => {
  const look = (
    steps: ReadonlyArray<Step>,
    slot: Slot,
  ): { readonly slot: Slot; readonly index: number } | null => {
    for (const [index, step] of steps.entries()) {
      if (step.id === id) return { slot, index }
      if (!isBlock(step)) continue
      for (const part of partsOf(step)) {
        const found = look(stepsOfPart(step, part) ?? [], { block: step.id, part })
        if (found !== null) return found
      }
    }
    return null
  }
  return look(document.steps, ROOT)
}

/** The ids of the document's steps. */
export const idsOf = (document: WorkflowDocument): ReadonlySet<string> =>
  new Set(allSteps(document.steps).map(({ step }) => step.id))

/** An id no step has yet, made from `base` (`fix`, `fix-2`, …), never a reserved name. */
export const freshId = (document: WorkflowDocument, base: string): string => {
  const taken = idsOf(document)
  const clean =
    base
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^[^a-z]+/, "")
      .replace(/-+$/, "")
      .slice(0, 36) || "step"
  // `vars` names the variables of the project, but in a workflow of before that has such a step.
  const reserved = ([...RESERVED_IDS, VARIABLES_HEAD] as ReadonlyArray<string>).includes(clean)
  if (!taken.has(clean) && !reserved) return clean
  for (let n = 2; ; n++) {
    const one = `${clean}-${n}`
    if (!taken.has(one)) return one
  }
}

/** What the code of a new step starts from. */
const NEW_CODE: ReadonlyArray<string> = [
  "// `input` holds what this step gets; what it returns is what the step gives.",
  "export default async function (input) {",
  "  return {}",
  "}",
]

/** A new step of `kind`, with an id free in `document` and what its kind needs to be one. */
export const newStep = (document: WorkflowDocument, kind: StepKind, base: string = kind): Step => {
  const id = freshId(document, base)
  switch (kind) {
    case "action":
      return { id, kind, action: "" }
    case "function":
      return { id, kind, function: "" }
    case "code":
      return { id, kind, code: NEW_CODE }
    case "event":
      return { id, kind, event: "" }
    case "ask":
      return { id, kind, question: "" }
    case "wait":
      return { id, kind, for: "10 minutes" }
    case "if":
      return { id, kind, cases: [{ when: "", steps: [] }] }
    case "parallel":
      return { id, kind, branches: [{ label: "1", steps: [] }] }
    case "each":
      return { id, kind, of: "", steps: [] }
    case "repeat":
      return { id, kind, until: "", upTo: 3, steps: [] }
  }
}

/** `steps` with `step` at `index`. */
const insertAt = (steps: ReadonlyArray<Step>, index: number, step: Step) => [
  ...steps.slice(0, index),
  step,
  ...steps.slice(index),
]

/**
 * `step` placed right after the step `after`, in its list; with `after` `null`, first in `slot`.
 * Unchanged when `after` is not a step, `slot` not a list, or `step`'s id (or one inside it) is
 * taken already.
 */
export const insertAfter = (
  document: WorkflowDocument,
  after: string | null,
  step: Step,
  slot: Slot = ROOT,
): WorkflowDocument => {
  const taken = idsOf(document)
  if (allSteps([step]).some(({ step: one }) => taken.has(one.id))) return document
  if (after === null) {
    if (stepsAt(document, slot) === null) return document
    return changeSlot(document, slot, (steps) => insertAt(steps, 0, step))
  }
  const at = locate(document, after)
  if (at === null) return document
  return changeSlot(document, at.slot, (steps) => insertAt(steps, at.index + 1, step))
}

/** The step `id` removed, with what it holds; unchanged when there is none. */
export const removeStep = (document: WorkflowDocument, id: string): WorkflowDocument => {
  const at = locate(document, id)
  if (at === null) return document
  return changeSlot(document, at.slot, (steps) => steps.filter((one) => one.id !== id))
}

/** The step `id`, read. */
const stepOf = (document: WorkflowDocument, id: string): Step | undefined =>
  allSteps(document.steps).find(({ step }) => step.id === id)?.step

/**
 * The step `id` moved a place: `up` earlier, `down` later. Beside a block, it goes into it (at the
 * end of its last part going up, at the start of its first going down); at the end of a block's
 * part, it leaves the block (before it going up, after it going down). Unchanged at the very first
 * or last place of the workflow.
 */
export const moveStep = (
  document: WorkflowDocument,
  id: string,
  direction: "up" | "down",
): WorkflowDocument => {
  const at = locate(document, id)
  const step = stepOf(document, id)
  if (at === null || step === undefined) return document
  const list = stepsAt(document, at.slot) ?? []
  const up = direction === "up"
  const neighbour = list[up ? at.index - 1 : at.index + 1]
  const without = removeStep(document, id)
  if (neighbour === undefined) {
    // At the edge of its list: out of its block, beside it.
    if (at.slot.block === null) return document
    const block = at.slot.block
    if (!up) return insertAfter(without, block, step)
    const where = locate(without, block)
    if (where === null) return document
    return changeSlot(without, where.slot, (steps) => insertAt(steps, where.index, step))
  }
  if (isBlock(neighbour)) {
    const parts = partsOf(neighbour)
    const part = up ? parts.at(-1) : parts[0]
    if (part !== undefined) {
      const slot: Slot = { block: neighbour.id, part }
      return changeSlot(without, slot, (steps) =>
        up ? [...steps, step] : insertAt(steps, 0, step),
      )
    }
  }
  // A plain step beside it: they change places.
  return changeSlot(document, at.slot, (steps) => {
    const next = [...steps]
    const other = up ? at.index - 1 : at.index + 1
    next[at.index] = neighbour
    next[other] = step
    return next
  })
}

/**
 * A copy of the step `id`, with what it holds, right after it: every step of the copy has an id of
 * its own, and what they read of each other is read in the copy. Gives the copy's id, `null` when
 * there is no such step.
 */
export const duplicateStep = (
  document: WorkflowDocument,
  id: string,
): { readonly document: WorkflowDocument; readonly copy: string | null } => {
  const step = stepOf(document, id)
  if (step === undefined) return { document, copy: null }
  let alone: WorkflowDocument = { version: 1, label: "", steps: [step] }
  let taken = document
  let copy = id
  for (const { step: one } of allSteps([step])) {
    const to = freshId(taken, one.id)
    alone = renameStep(alone, one.id, to)
    // Taken from now on, for the next ones.
    taken = { ...taken, steps: [...taken.steps, { id: to, kind: "ask", question: "" }] }
    if (one.id === id) copy = to
  }
  const [made] = alone.steps
  return made === undefined
    ? { document, copy: null }
    : { document: insertAfter(document, id, made), copy }
}

/** The kinds of block a step can be wrapped in. */
export type WrapKind = "if" | "parallel" | "each" | "repeat"

/**
 * The step `id` wrapped in a new block of `kind`, which takes its place: the step alone in its
 * first part. Unchanged when there is no such step.
 */
export const wrapIn = (
  document: WorkflowDocument,
  id: string,
  kind: WrapKind,
): WorkflowDocument => {
  const at = locate(document, id)
  const step = stepOf(document, id)
  if (at === null || step === undefined) return document
  const fresh = newStep(document, kind)
  if (!isBlock(fresh)) return document
  const block = withPart(fresh, 0, [step])
  return changeSlot(document, at.slot, (steps) => steps.map((one) => (one.id === id ? block : one)))
}

/** The step `id` changed by `change` (its id kept); unchanged when there is none. */
export const updateStep = (
  document: WorkflowDocument,
  id: string,
  change: (step: Step) => Step,
): WorkflowDocument => {
  const at = locate(document, id)
  if (at === null) return document
  return changeSlot(document, at.slot, (steps) =>
    steps.map((one) => (one.id === id ? { ...change(one), id } : one)),
  )
}

// ——— Undo and redo ———

/** What the bench can undo and redo: the documents before and after the one shown. */
export interface History {
  readonly past: ReadonlyArray<WorkflowDocument>
  readonly present: WorkflowDocument
  readonly future: ReadonlyArray<WorkflowDocument>
}

/** How many documents back undo goes. */
export const HISTORY_DEPTH = 100

export const historyOf = (present: WorkflowDocument): History => ({
  past: [],
  present,
  future: [],
})

/**
 * The last document undone to is kept when `next` only goes on with the same change: the letters
 * typed in one field are one step of undo.
 */
export const amended = (history: History, next: WorkflowDocument): History =>
  next === history.present ? history : { ...history, present: next, future: [] }

/** `next` shown, what was shown undoable; the same document changes nothing. */
export const pushed = (history: History, next: WorkflowDocument): History =>
  next === history.present
    ? history
    : {
        past: [...history.past, history.present].slice(-HISTORY_DEPTH),
        present: next,
        future: [],
      }

export const undone = (history: History): History => {
  const previous = history.past.at(-1)
  return previous === undefined
    ? history
    : {
        past: history.past.slice(0, -1),
        present: previous,
        future: [history.present, ...history.future],
      }
}

export const redone = (history: History): History => {
  const [next, ...rest] = history.future
  return next === undefined
    ? history
    : { past: [...history.past, history.present], present: next, future: rest }
}

type Choices = NonNullable<Extract<Step, { readonly kind: "ask" }>["choices"]>

/** The name a condition reads an answer by, made from its label: free among `others`. */
const choiceName = (label: string, others: Choices): string => {
  const plain = label
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+|_+$/g, "")
    .slice(0, 36)
  const base = plain === "" ? "answer" : plain
  const taken = new Set(others.map((one) => one.name))
  let name = base
  for (let count = 2; taken.has(name); count += 1) name = `${base}_${count}`
  return name
}

/** `choices` with one more, called `label`. */
export const addChoice = (choices: Choices, label: string): Choices => [
  ...choices,
  { name: choiceName(label, choices), label },
]

/** `choices` with the one at `index` called `label`, its name following its label. */
export const labelChoice = (choices: Choices, index: number, label: string): Choices =>
  choices.map((one, at) =>
    at === index
      ? {
          name: choiceName(
            label,
            choices.filter((_, other) => other !== index),
          ),
          label,
        }
      : one,
  )
