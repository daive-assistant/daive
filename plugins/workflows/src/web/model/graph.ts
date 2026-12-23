import {
  type CatalogSnapshot,
  isStepEnded,
  launchableIn,
  literal,
  parseSubjectKey,
  type RunStepView,
  type Text,
} from "@daive/sdk/contracts"
import type { FlowStatus, Tone, XY } from "@daive/sdk/ui"
import { WorkflowsMessages } from "../../messages.ts"
import {
  allSteps,
  type BlockStep,
  DEFAULT_AT_ONCE,
  eventOf,
  isBlock,
  type Step,
  type StepKind,
  type WorkflowDocument,
} from "../../shared/document.ts"
import { loneRef } from "../../shared/refs.ts"
import { AFTER, NEXT, partExit, partsShown, START } from "./exits.ts"

/**
 * The canvas of a workflow, pure: its cards, the lines between them and a frame per block, with
 * their positions. Every step has one card. A sequence runs left to right; a block's card has an
 * exit per part (a case, a branch, each item, each turn), which leads into a frame on its right
 * that holds the parts, stacked top to bottom, and a last exit, « After », whose line passes under
 * that frame to what follows. So a line never crosses another, and what is drawn is the tree. The
 * layout reads the document alone; what a run did (its heads) and what a try will do (its fates)
 * only dress the cards, so that a step that moves on never lays the canvas out again.
 */

// ——— The geometry of the SDK's canvas (`FlowCanvas`) ———

/** A card's width (`FLOW_CARD_WIDTH`). */
export const CARD_WIDTH = 256
/** A card with one exit (`flowCardHeight({ exits: [one] })`): a 64 px header and its borders. */
export const CARD_HEIGHT = 66
/** What an exit adds to a card that has several, and the room around them. */
const EXIT_ROW = 24
const EXITS_ROOM = 9
/** The height of a card with `exits` exits, as the canvas draws it (`flowCardHeight`). */
export const cardHeightOf = (exits: number): number =>
  CARD_HEIGHT + (exits > 1 ? EXITS_ROOM + exits * EXIT_ROW : 0)
/** From the top of a card, the height of its exit `index` of `exits`. */
export const exitHeightOf = (exits: number, index: number): number =>
  exits > 1 ? CARD_HEIGHT + 4 + index * EXIT_ROW + EXIT_ROW / 2 : CARD_HEIGHT / 2
/** Between two pieces of a sequence (`FLOW_GAP`). */
export const GAP = 80
/** Between a frame and what it holds (`FLOW_FRAME_PADDING`). */
export const FRAME_PADDING = 16
/** Above what a frame holds, the room of its label (`FLOW_FRAME_HEADER`). */
export const FRAME_HEADER = 28
/** Between two branches stacked in a block. */
export const BRANCH_GAP = 24
/** On the right of the last card of a branch, in its frame: the room of the "+" of its exit. */
const PLUS_ROOM = 32
/** Between a frame and the line that passes under it. */
const UNDER = 20
/** The room an empty part takes beside the others: the "+" of its exit is drawn there. */
const EMPTY_PART = 24

export { START }

// ——— What `graphOf` gives ———

/** What a try will do of a step, as the bench says it (`Fate` of the plugin's RPCs). */
export interface GraphFate {
  readonly fate: "kept" | "runs"
  readonly why: "same" | "changed" | "actionChanged" | "after" | "failed" | "never"
}

/** A word on a card's top edge, in words and a tone (never the tone alone). */
export interface GraphMark {
  readonly text: Text
  readonly tone: Tone
}

/** An exit of a card; its label shows when the card has several. */
export interface GraphExit {
  readonly id: string
  readonly label: Text | null
}

/** One card. */
export interface GraphNode {
  /** The step's id (unique in the workflow), or `$start`. */
  readonly id: string
  readonly kind: StepKind | "start"
  /** The step it draws; `null` for the start. */
  readonly step: Step | null
  /** Its label as the document writes it, else what its block does, else its id. */
  readonly title: Text
  /** What it calls, asks, waits on or repeats over, as the document writes it; `null`: nothing. */
  readonly summary: Text | null
  /** The head it shows: the step's key in the journal, its last turn's in a `repeat`. */
  readonly key: string | null
  readonly position: XY
  /** Where it leads: one exit, or a block's parts then « After » (`exits.ts`). */
  readonly exits: ReadonlyArray<GraphExit>
  /** In a run, where it is; absent while editing. */
  readonly status: FlowStatus | undefined
  readonly mark: GraphMark | null
  /** The line under its label: what it gave, how far its items went, what went wrong. */
  readonly detail: Text | null
}

/** A line from a card to the next. */
export interface GraphEdge {
  readonly id: string
  readonly source: string
  /** The exit it leaves (`exits.ts`). */
  readonly exit: string
  readonly target: string
  /** The height it passes at: under the frame of the block it leaves; absent, straight on. */
  readonly route?: number | undefined
  /** In a run: the path went this way. */
  readonly taken: boolean
}

/** A frame around the parts of a block, on the right of its card; none for a block still empty. */
export interface GraphFrame {
  readonly id: string
  /** The block step. */
  readonly step: string
  readonly kind: BlockStep["kind"]
  /** Its label, read as one line: the parts are joined by ` · `. */
  readonly label: ReadonlyArray<Text>
  /** Every card inside it, those of the frames inside it included. */
  readonly nodes: ReadonlyArray<string>
  /** The head of its block it shows (its last turn's in a `repeat`); `null` before it began. */
  readonly key: string | null
  readonly box: XY & { readonly width: number; readonly height: number }
}

export interface Graph {
  readonly nodes: ReadonlyArray<GraphNode>
  readonly edges: ReadonlyArray<GraphEdge>
  readonly frames: ReadonlyArray<GraphFrame>
}

// ——— The layout: the document alone ———

/** A card as laid out, before a run dresses it. */
interface PlacedCard {
  readonly id: string
  readonly kind: GraphNode["kind"]
  readonly step: Step | null
  /** The template of its key: an `[]` per `each` or `repeat` around it (`green[].fix`). */
  readonly template: string | null
  readonly position: XY
  /** How many exits it has: its height. */
  readonly exits: number
}

interface PlacedFrame {
  readonly id: string
  readonly step: BlockStep
  readonly kind: GraphFrame["kind"]
  /** The template of the block's key. */
  readonly template: string
  readonly nodes: ReadonlyArray<string>
  readonly box: GraphFrame["box"]
}

/** What the layout gives: everything but what a run says. */
export interface Layout {
  readonly cards: ReadonlyArray<PlacedCard>
  readonly edges: ReadonlyArray<Omit<GraphEdge, "taken">>
  readonly frames: ReadonlyArray<PlacedFrame>
}

/** A piece of a sequence: a step's card, or a block's with its parts, its card at the origin. */
interface Piece {
  readonly width: number
  readonly height: number
  readonly cards: ReadonlyArray<PlacedCard>
  readonly frames: ReadonlyArray<PlacedFrame>
  readonly edges: ReadonlyArray<Omit<GraphEdge, "taken">>
  /** The card a line into the piece reaches. */
  readonly entry: string
  /** What a line out of the piece leaves, and the height it passes at. */
  readonly out: Pick<GraphEdge, "source" | "exit" | "route">
}

const lower = <A extends { readonly route?: number | undefined }>(one: A, by: number): A =>
  one.route === undefined ? one : { ...one, route: one.route + by }

const moved = (piece: Piece, by: XY): Piece => ({
  ...piece,
  cards: piece.cards.map((card) => ({
    ...card,
    position: { x: card.position.x + by.x, y: card.position.y + by.y },
  })),
  frames: piece.frames.map((frame) => ({
    ...frame,
    box: { ...frame.box, x: frame.box.x + by.x, y: frame.box.y + by.y },
  })),
  edges: piece.edges.map((edge) => lower(edge, by.y)),
  out: lower(piece.out, by.y),
})

const joined = (out: Piece["out"], target: string): Omit<GraphEdge, "taken"> => ({
  id: `${out.source}:${out.exit}>${target}`,
  ...out,
  target,
})

/** The template of a key under `prefix`: `prefix` already ends with `.` when it is not empty. */
const keyOf = (prefix: string, id: string) => `${prefix}${id}`

/** The prefix of the keys inside a block: an `each` and a `repeat` number their items or turns. */
const prefixIn = (step: BlockStep, prefix: string) =>
  step.kind === "each" || step.kind === "repeat" ? `${prefix}${step.id}[].` : prefix

/** Pieces left to right, each top-aligned, `GAP` apart, linked in order. `null` for none. */
const sequence = (pieces: ReadonlyArray<Piece>): Piece | null => {
  const [first] = pieces
  if (first === undefined) return null
  let x = 0
  const placed = pieces.map((piece) => {
    const here = moved(piece, { x, y: 0 })
    x += piece.width + GAP
    return here
  })
  return {
    width: x - GAP,
    height: Math.max(...pieces.map((piece) => piece.height)),
    cards: placed.flatMap((piece) => piece.cards),
    frames: placed.flatMap((piece) => piece.frames),
    edges: placed.flatMap((piece, index) => {
      const next = placed[index + 1]
      return [...piece.edges, ...(next === undefined ? [] : [joined(piece.out, next.entry)])]
    }),
    entry: first.entry,
    out: placed.at(-1)?.out ?? first.out,
  }
}

/** The steps of each part of a block, in the order of its exits; a missing Otherwise is empty. */
const partsIn = (step: BlockStep): ReadonlyArray<ReadonlyArray<Step>> => {
  switch (step.kind) {
    case "if":
      return [...step.cases.map((one) => one.steps), step.otherwise ?? []]
    case "parallel":
      return step.branches.map((one) => one.steps)
    case "each":
    case "repeat":
      return [step.steps]
  }
}

const stepPiece = (step: Step, prefix: string): Piece => {
  const template = keyOf(prefix, step.id)
  const position = { x: 0, y: 0 }
  if (!isBlock(step)) {
    return {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      cards: [{ id: step.id, kind: step.kind, step, template, position, exits: 1 }],
      frames: [],
      edges: [],
      entry: step.id,
      out: { source: step.id, exit: NEXT },
    }
  }
  const inside = prefixIn(step, prefix)
  const parts = partsIn(step).map((steps) => sequence(steps.map((one) => stepPiece(one, inside))))
  const exits = parts.length + 1
  const card: PlacedCard = { id: step.id, kind: step.kind, step, template, position, exits }
  const height = cardHeightOf(exits)
  const last = exitHeightOf(exits, exits - 1)
  // The parts stacked in the frame. An empty one before another keeps its row: its "+" is there.
  let y = FRAME_PADDING + FRAME_HEADER
  let bottom = 0
  const placed = parts.flatMap((part, index) => {
    if (part === null) {
      y += EMPTY_PART + BRANCH_GAP
      return []
    }
    const here = moved(part, { x: CARD_WIDTH + GAP, y })
    bottom = y + part.height
    y = bottom + BRANCH_GAP
    return [{ index, part: here }]
  })
  if (placed.length === 0) {
    return {
      // Its exits' "+" are on its right: what follows leaves them room.
      width: CARD_WIDTH + PLUS_ROOM,
      height,
      cards: [card],
      frames: [],
      edges: [],
      entry: step.id,
      out: { source: step.id, exit: AFTER, route: last },
    }
  }
  const inner = placed.flatMap(({ part }) => part.cards)
  const box = {
    x: CARD_WIDTH + GAP - FRAME_PADDING,
    y: 0,
    width: Math.max(...placed.map(({ part }) => part.width)) + 2 * FRAME_PADDING + PLUS_ROOM,
    height: bottom + FRAME_PADDING,
  }
  const route = Math.max(last, box.height + UNDER)
  return {
    width: box.x + box.width,
    height: Math.max(height, route),
    cards: [card, ...inner],
    frames: [
      { id: step.id, step, kind: step.kind, template, nodes: inner.map((one) => one.id), box },
      ...placed.flatMap(({ part }) => part.frames),
    ],
    edges: placed.flatMap(({ index, part }) => [
      joined({ source: step.id, exit: partExit(index) }, part.entry),
      ...part.edges,
    ]),
    entry: step.id,
    out: { source: step.id, exit: AFTER, route },
  }
}

/**
 * Where every card and frame of `document` goes, and the lines between the cards: the start on
 * the left, then the steps. Reads the document alone. Pure.
 */
export const layoutOf = (document: WorkflowDocument): Layout => {
  const start: PlacedCard = {
    id: START,
    kind: "start",
    step: null,
    template: null,
    position: { x: 0, y: 0 },
    exits: 1,
  }
  const steps = sequence(document.steps.map((step) => stepPiece(step, "")))
  if (steps === null) return { cards: [start], edges: [], frames: [] }
  const after = moved(steps, { x: CARD_WIDTH + GAP, y: 0 })
  return {
    cards: [start, ...after.cards],
    edges: [joined({ source: START, exit: NEXT }, after.entry), ...after.edges],
    frames: after.frames,
  }
}

/**
 * What the layout depends on: the tree of steps and their kinds. Two documents of the same
 * structure are laid out the same; a change of an input or a label is not a change of structure
 * (`graphOf` reads them from the document itself).
 */
export const structureOf = (document: WorkflowDocument): string => {
  const of = (steps: ReadonlyArray<Step>): unknown =>
    steps.map((step) => {
      switch (step.kind) {
        case "if":
          return [
            step.id,
            step.kind,
            step.cases.map((one) => of(one.steps)),
            step.otherwise === undefined ? null : of(step.otherwise),
          ]
        case "parallel":
          return [step.id, step.kind, step.branches.map((one) => of(one.steps))]
        case "each":
        case "repeat":
          return [step.id, step.kind, of(step.steps)]
        default:
          return [step.id, step.kind]
      }
    })
  return JSON.stringify(of(document.steps))
}

/**
 * `layoutOf`, computed again only when the structure of the document changes (`structureOf`): what
 * the run panel keeps for as long as it shows one run. `computed` counts the layouts made.
 */
export const makeLayoutCache = () => {
  let held: { readonly structure: string; readonly layout: Layout } | null = null
  let computed = 0
  return {
    layoutOf: (document: WorkflowDocument): Layout => {
      const structure = structureOf(document)
      if (held !== null && held.structure === structure) return held.layout
      computed += 1
      held = { structure, layout: layoutOf(document) }
      return held.layout
    },
    computed: () => computed,
  }
}

// ——— What a run says of the cards ———

/** A head's key with its items and turns taken out: `green[2].fix` → `green[].fix`. */
export const templateOf = (key: string): string => key.replace(/\[\d+\]/g, "[]")

/** The numbers of the items and turns of a key, outermost first: `a[2].b[5].c` → `[2, 5]`. */
const indicesOf = (key: string): ReadonlyArray<number> =>
  [...key.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]))

/** The heads of a run by the template of their key. */
export const headsByTemplate = (
  heads: ReadonlyMap<string, RunStepView>,
): ReadonlyMap<string, ReadonlyArray<RunStepView>> => {
  const grouped = new Map<string, Array<RunStepView>>()
  for (const head of heads.values()) {
    const template = templateOf(head.key)
    const list = grouped.get(template)
    if (list === undefined) grouped.set(template, [head])
    else list.push(head)
  }
  return grouped
}

/**
 * Which of the `[]` of a template are turns of a `repeat` (the others are items of an `each`),
 * outermost first.
 */
const turnsOf = (
  template: string,
  blocks: ReadonlyMap<string, BlockStep>,
): ReadonlyArray<boolean> =>
  [...template.matchAll(/([a-z][a-z0-9-]*)\[\]/g)].map(
    (match) => blocks.get(match[1] ?? "")?.kind === "repeat",
  )

/**
 * The heads a card shows: in each `repeat` around it, its last turn only (outermost first); in an
 * `each`, every item's.
 */
const shownHeads = (
  heads: ReadonlyArray<RunStepView>,
  turns: ReadonlyArray<boolean>,
): ReadonlyArray<RunStepView> => {
  let kept = heads
  turns.forEach((turn, at) => {
    if (!turn || kept.length < 2) return
    const last = Math.max(...kept.map((head) => indicesOf(head.key)[at] ?? 0))
    kept = kept.filter((head) => (indicesOf(head.key)[at] ?? 0) === last)
  })
  return kept
}

const STATUS: Readonly<Record<RunStepView["state"], FlowStatus>> = {
  working: "running",
  sending: "running",
  needsMe: "waiting",
  waiting: "waiting",
  done: "done",
  failed: "failed",
  skipped: "pending",
  stopped: "stopped",
}

const text = WorkflowsMessages.text

/** How a card's heads are told on it: one head as it is, several (an `each`'s items) counted. */
const dressOf = (
  heads: ReadonlyArray<RunStepView>,
): Pick<GraphNode, "status" | "mark" | "detail" | "key"> => {
  const [one] = heads
  if (one === undefined) return { status: "pending", mark: null, detail: null, key: null }
  if (heads.length === 1) {
    return {
      key: one.key,
      status: STATUS[one.state],
      mark:
        one.state === "needsMe"
          ? { text: text("mark.needsMe"), tone: "waiting" }
          : one.state === "skipped"
            ? { text: text("mark.skipped"), tone: "neutral" }
            : one.keptFrom !== null
              ? { text: text("fate.kept"), tone: "success" }
              : null,
      detail: one.state === "failed" || one.state === "stopped" ? one.error : one.detail,
    }
  }
  const count = (states: ReadonlyArray<RunStepView["state"]>) =>
    heads.filter((head) => states.includes(head.state)).length
  const needsMe = count(["needsMe"])
  const working = count(["working", "sending", "waiting"])
  const failed = count(["failed", "stopped"])
  const done = heads.filter((head) => isStepEnded(head.state) && head.state !== "failed").length
  const status: FlowStatus =
    needsMe > 0 ? "waiting" : working > 0 ? "running" : failed > 0 ? "failed" : "done"
  return {
    key: null,
    status,
    mark:
      needsMe > 0
        ? { text: text("run.needsMe", { count: needsMe }), tone: "waiting" }
        : failed > 0
          ? { text: text("run.failed", { count: failed }), tone: "danger" }
          : null,
    detail: done + working === 0 ? null : text("run.progress", { done, working }),
  }
}

/** What a try will do of a step, as a mark: `kept`, `will run` and why. */
const fateMark = (fate: GraphFate): GraphMark =>
  fate.fate === "kept"
    ? { text: text("fate.kept"), tone: "success" }
    : fate.why === "actionChanged"
      ? { text: text("fate.actionChanged"), tone: "warning" }
      : fate.why === "changed"
        ? { text: text("fate.changed"), tone: "warning" }
        : { text: text("fate.runs"), tone: "info" }

/** How many items an `each` froze, as its head says it (`run.items`); `null` before it did. */
export const itemCountOf = (head: RunStepView | undefined): number | null => {
  const detail = head?.detail
  if (detail === undefined || detail === null || !("key" in detail)) return null
  const items = text("run.items", { count: 0 })
  if (!("key" in items) || detail.key !== items.key) return null
  const count = detail.params?.count
  return typeof count === "number" ? count : null
}

/** The text of a reference without its braces; the text as it is otherwise. */
const bare = (given: string): string => loneRef(given)?.text ?? given

/**
 * What a step is called on its card: its label; without one, what it calls in the words of
 * `catalog`, else its id.
 */
export const titleOf = (step: Step, catalog: CatalogSnapshot | null = null): Text => {
  if (step.label !== undefined && step.label.trim() !== "") return literal(step.label)
  switch (step.kind) {
    case "action": {
      const subject = catalog === null ? null : parseSubjectKey(step.action)
      const action = subject === null || catalog === null ? null : launchableIn(catalog, subject)
      return action?.label ?? literal(step.id)
    }
    case "function":
      return catalog?.functions.find((one) => one.id === step.function)?.label ?? literal(step.id)
    case "event":
      return (catalog === null ? null : eventOf(catalog, step.event))?.label ?? text("step.event")
    case "if":
    case "parallel":
    case "repeat":
      return text(`step.${step.kind}`)
    case "each": {
      const name = loneRef(step.of)?.path.at(-1)
      return name === undefined ? text("step.each") : text("step.forEachOf", { name })
    }
    default:
      // An id I did not write (`ask`, `wait-2`) says less than what the step does.
      return new RegExp(`^${step.kind}(-\\d+)?$`).test(step.id)
        ? text(`step.${step.kind}`)
        : literal(step.id)
  }
}

const written = (value: string | undefined): Text | null =>
  value === undefined || value.trim() === "" ? null : literal(value)

/** The line under a card's title: what the step calls, asks, waits on or goes over. */
export const summaryOf = (step: Step): Text | null => {
  switch (step.kind) {
    case "action":
      return step.session === undefined
        ? written(step.action)
        : text("step.goesOnIn", { step: step.session })
    case "function":
      return written(step.function)
    case "event":
      return written(step.event)
    case "code":
      // Its first line that says something: a comment tells what it does.
      return written(
        step.code
          .map((line) => line.trim().replace(/^\/\/\s*/, ""))
          .find((line) => line !== "" && !line.startsWith("import ")),
      )
    case "ask":
      return written(step.question)
    case "wait":
      return written(step.until ?? step.for)
    case "if":
      return text("block.cases", { count: step.cases.length })
    case "parallel":
      return text("block.branches", { count: step.branches.length })
    case "each":
      return written(bare(step.of))
    case "repeat":
      return written(step.until)
  }
}

/** The label of a frame: how what it holds runs, and in a run where it is. */
const frameLabel = (
  step: BlockStep,
  shown: ReadonlyArray<RunStepView>,
  run: boolean,
): ReadonlyArray<Text> => {
  const [head] = shown
  switch (step.kind) {
    case "each": {
      const atOnce = step.atOnce ?? DEFAULT_AT_ONCE
      const name = step.label ?? loneRef(step.of)?.path.at(-1) ?? step.id
      const total = itemCountOf(head) ?? head?.progress?.total ?? null
      return [
        total === null || !run
          ? text("frame.each", { atOnce })
          : text("run.eachOf", { count: total, name, atOnce }),
      ]
    }
    case "repeat": {
      const turn = head === undefined ? null : Math.max(...indicesOf(head.key), 0)
      return [
        run && turn !== null
          ? text("frame.turn", { turn: turn + 1, upTo: step.upTo })
          : text("frame.repeat", { upTo: step.upTo }),
      ]
    }
    case "if":
      return [text("frame.if")]
    case "parallel":
      return [text("frame.parallel")]
  }
}

/** Every block of a document by its id. */
const blocksOf = (steps: ReadonlyArray<Step>, into = new Map<string, BlockStep>()) => {
  for (const step of steps) {
    if (!isBlock(step)) continue
    into.set(step.id, step)
    if (step.kind === "if") {
      for (const one of step.cases) blocksOf(one.steps, into)
      if (step.otherwise !== undefined) blocksOf(step.otherwise, into)
    } else if (step.kind === "parallel") {
      for (const one of step.branches) blocksOf(one.steps, into)
    } else blocksOf(step.steps, into)
  }
  return into
}

/**
 * The canvas of `document` (laid out by `layout`, `layoutOf(document)` when absent), its cards
 * dressed by the run's `heads` (`null` while editing: no status) and a try's `fates`, by step id.
 * Pure.
 */
export const graphOf = (
  document: WorkflowDocument,
  heads: ReadonlyMap<string, RunStepView> | null,
  fates: Readonly<Record<string, GraphFate>>,
  layout: Layout = layoutOf(document),
): Graph => {
  const run = heads !== null
  const grouped = heads === null ? new Map() : headsByTemplate(heads)
  const blocks = blocksOf(document.steps)
  const shownOf = (template: string | null) =>
    template === null ? [] : shownHeads(grouped.get(template) ?? [], turnsOf(template, blocks))
  // The steps as the document says them now: a layout kept across changes holds older ones.
  const steps = new Map(allSteps(document.steps).map(({ step }) => [step.id, step]))
  const nodes = layout.cards.map((card): GraphNode => {
    const step = card.step === null ? null : (steps.get(card.id) ?? card.step)
    const base = {
      id: card.id,
      kind: card.kind,
      step,
      title: step === null ? text("run.start") : titleOf(step),
      summary: step === null ? null : summaryOf(step),
      position: card.position,
      exits:
        step !== null && isBlock(step)
          ? [...partsShown(step), { id: AFTER, label: text("exit.after") }]
          : [{ id: NEXT, label: null }],
    }
    if (card.kind === "start") {
      return {
        ...base,
        key: null,
        status: run ? "done" : undefined,
        mark: null,
        detail: null,
      }
    }
    const fate = fates[card.id]
    const dress = dressOf(shownOf(card.template))
    if (!run) {
      return {
        ...base,
        key: null,
        status: undefined,
        mark: fate === undefined ? null : fateMark(fate),
        detail: null,
      }
    }
    return { ...base, ...dress }
  })
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const started = (id: string) => {
    const status = byId.get(id)?.status
    return status !== undefined && status !== "pending"
  }
  return {
    nodes,
    edges: layout.edges.map((edge) => ({
      ...edge,
      taken: run && started(edge.source) && started(edge.target),
    })),
    frames: layout.frames.map((frame) => {
      const shown = shownOf(frame.template)
      return {
        id: frame.id,
        step: frame.step.id,
        kind: frame.kind,
        label: frameLabel(blocks.get(frame.step.id) ?? frame.step, shown, run),
        nodes: frame.nodes,
        key: shown.length !== 1 ? null : (shown[0]?.key ?? null),
        box: frame.box,
      }
    }),
  }
}
