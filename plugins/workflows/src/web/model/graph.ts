import { isStepEnded, literal, type RunStepView, type Text } from "@daive/sdk/contracts"
import type { FlowStatus, Tone, XY } from "@daive/sdk/ui"
import { WorkflowsMessages } from "../../messages.ts"
import {
  allSteps,
  type BlockStep,
  DEFAULT_AT_ONCE,
  isBlock,
  type Step,
  type StepKind,
  type WorkflowDocument,
} from "../../shared/document.ts"
import { loneRef } from "../../shared/refs.ts"

/**
 * The canvas of a workflow, pure: its cards, the lines between them and a frame per block, with
 * their positions. A tree of steps is series-parallel, so it is laid out without a crossing by
 * construction: a sequence runs left to right, the branches of a block are stacked top to bottom
 * (each in its own band), a block is a frame around its content, and every line joins two pieces
 * next to each other in one sequence. The layout reads the document alone; what a run did (its
 * heads) and what a try will do (its fates) only dress the cards, so that a step that moves on
 * never lays the canvas out again.
 */

// ——— The geometry of the SDK's canvas (`FlowCanvas`) ———

/** A card's width (`FLOW_CARD_WIDTH`). */
export const CARD_WIDTH = 256
/** A card with one exit (`flowCardHeight({ exits: [one] })`): a 64 px header and its borders. */
export const CARD_HEIGHT = 66
/** Between two pieces of a sequence (`FLOW_GAP`). */
export const GAP = 80
/** Between a frame and what it holds (`FLOW_FRAME_PADDING`). */
export const FRAME_PADDING = 16
/** Above what a frame holds, the room of its label (`FLOW_FRAME_HEADER`). */
export const FRAME_HEADER = 28
/** Between two branches stacked in a block. */
export const BRANCH_GAP = 24

/** The id of the card the workflow starts from: its target, or nothing. */
export const START = "$start"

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

/** One card. */
export interface GraphNode {
  /** The step's id (unique in the workflow), `$start`, or a block's placeholder. */
  readonly id: string
  /** What it is: a kind of step, the start, or an empty block's placeholder. */
  readonly kind: StepKind | "start" | "empty"
  /** The step it draws; `null` for the start and a placeholder. */
  readonly step: Step | null
  /** Its label as the document writes it (`label`, else `id`); empty for the start. */
  readonly title: string
  /** The head it shows: the step's key in the journal, its last turn's in a `repeat`. */
  readonly key: string | null
  readonly position: XY
  /** Whether a line leaves it. */
  readonly exits: boolean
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
  readonly target: string
  /** From the end of a branch to what follows its block: where branches meet. */
  readonly join: boolean
  /**
   * The x of the gap it crosses between its two pieces, where it turns: it leaves its card along
   * its row, goes up or down there, and reaches its card along that card's row. The lines of one
   * gap share that column and never cross; the rows they run along are empty.
   */
  readonly via: number
  /** In a run: the path went this way. */
  readonly taken: boolean
}

/** A frame around a block. */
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
  /** Its box, as the canvas computes it from its cards (`flowFrameBoxes`). */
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

/** A piece of a sequence: a card or a block, its box at the origin, its first and last cards. */
interface Piece {
  readonly width: number
  readonly height: number
  readonly cards: ReadonlyArray<PlacedCard>
  readonly frames: ReadonlyArray<PlacedFrame>
  readonly edges: ReadonlyArray<Omit<GraphEdge, "taken">>
  /** The cards a line into the piece reaches, top to bottom. */
  readonly entries: ReadonlyArray<string>
  /** The cards a line out of the piece leaves, top to bottom. */
  readonly exits: ReadonlyArray<string>
}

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
  edges: piece.edges.map((edge) => ({ ...edge, via: edge.via + by.x })),
})

/**
 * The lines from the last cards of one piece to the first cards of the next, without a crossing:
 * every exit to the first entry, and the last exit to every other entry. Leaving a block of
 * several branches, they are joins.
 */
const linked = (
  exits: ReadonlyArray<string>,
  entries: ReadonlyArray<string>,
  via: number,
): ReadonlyArray<Omit<GraphEdge, "taken">> => {
  const [first, ...others] = entries
  const last = exits.at(-1)
  if (first === undefined || last === undefined) return []
  const join = exits.length > 1
  return [
    ...exits.map((source) => ({ id: `${source}>${first}`, source, target: first, join, via })),
    ...others.map((target) => ({
      id: `${last}>${target}`,
      source: last,
      target,
      join: false,
      via,
    })),
  ]
}

/** The template of a key under `prefix`: `prefix` already ends with `.` when it is not empty. */
const keyOf = (prefix: string, id: string) => `${prefix}${id}`

/** The prefix of the keys inside a block: an `each` and a `repeat` number their items or turns. */
const prefixIn = (step: BlockStep, prefix: string) =>
  step.kind === "each" || step.kind === "repeat" ? `${prefix}${step.id}[].` : prefix

const cardPiece = (card: PlacedCard): Piece => ({
  width: CARD_WIDTH,
  height: CARD_HEIGHT,
  cards: [card],
  frames: [],
  edges: [],
  entries: [card.id],
  exits: [card.id],
})

/** Pieces left to right, each top-aligned, `GAP` apart, linked in order. `null` for none. */
const sequence = (pieces: ReadonlyArray<Piece>): Piece | null => {
  if (pieces.length === 0) return null
  let x = 0
  const placed: Array<Piece> = []
  /** The x where each piece begins: the gap before it is the `GAP` just left of it. */
  const starts: Array<number> = []
  for (const piece of pieces) {
    placed.push(moved(piece, { x, y: 0 }))
    starts.push(x)
    x += piece.width + GAP
  }
  return {
    width: x - GAP,
    height: Math.max(...pieces.map((piece) => piece.height)),
    cards: placed.flatMap((piece) => piece.cards),
    frames: placed.flatMap((piece) => piece.frames),
    edges: [
      ...placed.flatMap((piece) => piece.edges),
      ...placed
        .slice(1)
        .flatMap((piece, index) =>
          linked(placed[index]?.exits ?? [], piece.entries, (starts[index + 1] ?? 0) - GAP / 2),
        ),
    ],
    entries: placed[0]?.entries ?? [],
    exits: placed.at(-1)?.exits ?? [],
  }
}

/** Branches stacked top to bottom, `BRANCH_GAP` apart, left-aligned. */
const stacked = (pieces: ReadonlyArray<Piece>): Piece => {
  let y = 0
  const placed: Array<Piece> = []
  for (const piece of pieces) {
    placed.push(moved(piece, { x: 0, y }))
    y += piece.height + BRANCH_GAP
  }
  return {
    width: Math.max(...pieces.map((piece) => piece.width)),
    height: y - BRANCH_GAP,
    cards: placed.flatMap((piece) => piece.cards),
    frames: placed.flatMap((piece) => piece.frames),
    edges: placed.flatMap((piece) => piece.edges),
    entries: placed.flatMap((piece) => piece.entries),
    exits: placed.flatMap((piece) => piece.exits),
  }
}

/** `content` in a frame: its padding on every side, its label's room above. */
const framed = (content: Piece, frame: Omit<PlacedFrame, "nodes" | "box">): Piece => {
  const inner = moved(content, { x: FRAME_PADDING, y: FRAME_PADDING + FRAME_HEADER })
  const width = content.width + 2 * FRAME_PADDING
  const height = content.height + 2 * FRAME_PADDING + FRAME_HEADER
  return {
    ...inner,
    width,
    height,
    frames: [
      { ...frame, nodes: inner.cards.map((card) => card.id), box: { x: 0, y: 0, width, height } },
      ...inner.frames,
    ],
  }
}

/** The steps of a branch, or the placeholder of an empty one. */
const branchPiece = (steps: ReadonlyArray<Step>, prefix: string, empty: string): Piece =>
  sequence(steps.map((step) => stepPiece(step, prefix))) ??
  cardPiece({ id: empty, kind: "empty", step: null, template: null, position: { x: 0, y: 0 } })

const stepPiece = (step: Step, prefix: string): Piece => {
  if (!isBlock(step)) {
    return cardPiece({
      id: step.id,
      kind: step.kind,
      step,
      template: keyOf(prefix, step.id),
      position: { x: 0, y: 0 },
    })
  }
  const template = keyOf(prefix, step.id)
  const inside = prefixIn(step, prefix)
  const block = { id: step.id, step, kind: step.kind, template }
  switch (step.kind) {
    case "each":
    case "repeat":
      return framed(branchPiece(step.steps, inside, `${step.id}$empty`), block)
    case "if":
    case "parallel": {
      const branches =
        step.kind === "if"
          ? [
              ...step.cases.map((one) => one.steps),
              ...(step.otherwise === undefined ? [] : [step.otherwise]),
            ]
          : step.branches.map((one) => one.steps)
      const pieces = branches.map((steps, index) =>
        branchPiece(steps, inside, `${step.id}$empty${index}`),
      )
      return framed(
        pieces.length === 0
          ? cardPiece({
              id: `${step.id}$empty`,
              kind: "empty",
              step: null,
              template: null,
              position: { x: 0, y: 0 },
            })
          : stacked(pieces),
        block,
      )
    }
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
  }
  const steps = sequence(document.steps.map((step) => stepPiece(step, "")))
  if (steps === null) return { cards: [start], edges: [], frames: [] }
  const after = moved(steps, { x: CARD_WIDTH + GAP, y: 0 })
  return {
    cards: [start, ...after.cards],
    edges: [...linked([START], after.entries, CARD_WIDTH + GAP / 2), ...after.edges],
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
    detail: text("run.progress", { done, working }),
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

/** The label of a frame: what the block is, and in a run where it is. */
const frameLabel = (
  step: BlockStep,
  shown: ReadonlyArray<RunStepView>,
  run: boolean,
): ReadonlyArray<Text> => {
  const [head] = shown
  switch (step.kind) {
    case "each": {
      const name = step.label ?? loneRef(step.of)?.path.at(-1) ?? step.id
      const total = itemCountOf(head) ?? head?.progress?.total ?? null
      return [
        total === null || !run
          ? text("step.forEachOf", { name })
          : text("run.eachOf", { count: total, name, atOnce: step.atOnce ?? DEFAULT_AT_ONCE }),
      ]
    }
    case "repeat": {
      const turn = head === undefined ? null : Math.max(...indicesOf(head.key), 0)
      return [
        text("step.repeatUntil", { what: step.label ?? step.until }),
        ...(run && turn !== null ? [text("run.turn", { turn: turn + 1, upTo: step.upTo })] : []),
      ]
    }
    case "if":
      return [step.label === undefined ? text("step.if") : literal(step.label)]
    case "parallel":
      return [step.label === undefined ? text("step.parallel") : literal(step.label)]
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
  const exits = new Set(layout.edges.map((edge) => edge.source))
  // The steps as the document says them now: a layout kept across changes holds older ones.
  const steps = new Map(allSteps(document.steps).map(({ step }) => [step.id, step]))
  const nodes = layout.cards.map((card): GraphNode => {
    const step = card.step === null ? null : (steps.get(card.id) ?? card.step)
    const base = {
      id: card.id,
      kind: card.kind,
      step,
      title: step === null ? "" : (step.label ?? step.id),
      position: card.position,
      exits: exits.has(card.id),
    }
    if (card.kind === "start" || card.kind === "empty") {
      return {
        ...base,
        key: null,
        status: run && card.kind === "start" ? "done" : undefined,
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
      taken: run && byId.get(edge.source)?.status === "done" && started(edge.target),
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
