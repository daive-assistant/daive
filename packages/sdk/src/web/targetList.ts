import {
  isTextKey,
  type StageInfo,
  type TargetKindInfo,
  type TargetSnapshot,
  type Text,
  type ViewPage,
} from "../contracts/index.ts"
import type { IconComponent, StageLook } from "./plugin.ts"

/**
 * What the frame of a list of targets shows, from the kind as the
 * catalog declares it and the `ViewPage` of each of its views: view tabs with their counts, the
 * stage tabs of the current view with theirs, the rows the stage and the text filter leave, and
 * what the shown cap says. Pure, the same for every plugin.
 */

/** A contract tone as the components draw it. */
export type FrameTone = "success" | "waiting" | "danger" | "neutral" | "info" | "working"

export const TONE_OF_STAGE: Readonly<Record<StageInfo["tone"], FrameTone>> = {
  ok: "success",
  warn: "waiting",
  danger: "danger",
  neutral: "neutral",
}

/** A stage's look from its plugin (`TargetLook.stages`): its tone, finer than the contract's. */
export const TONE_OF_LOOK: Readonly<Record<NonNullable<StageLook["tone"]>, FrameTone>> = {
  ok: "success",
  warn: "waiting",
  danger: "danger",
  neutral: "neutral",
  info: "info",
  accent: "working",
}

export interface FrameStageModel {
  readonly id: string
  readonly label: Text
  readonly rule?: Text
  readonly tone: FrameTone
  readonly icon?: IconComponent | undefined
  /** The rows of the stage the filters leave. */
  readonly count: number
  readonly empty?: Text
}

/** A view as a row of tabs: its label, "All" and its stages (its blocks are filters). */
export interface FrameGroupModel {
  readonly id: string
  readonly label: Text
  /** The rows of the view the filters leave: the count of "All". */
  readonly all: number
  readonly stages: ReadonlyArray<FrameStageModel>
  /**
   * Its blocks counted in the whole view, whatever the stage: what the views' column lists under
   * the stages (`blocksIn: "view"`).
   */
  readonly blocks: ReadonlyArray<FrameStageModel>
}

export interface FrameModel {
  readonly groups: ReadonlyArray<FrameGroupModel>
  /** The view shown: the one asked for, else the first. */
  readonly view: string | null
  /** The stage shown, `null` for every stage (an unknown stage shows every stage). */
  readonly stage: string | null
  /**
   * The blocks of the current view, as filters: counted in the current stage, or in the whole view
   * with `blocksIn: "view"`.
   */
  readonly blocks: ReadonlyArray<FrameStageModel>
  /** The block that narrows the rows, `null` for none (an unknown block narrows nothing). */
  readonly block: string | null
  /**
   * The filter the person made that narrows every view, `null` for none (one the kind no longer
   * has narrows nothing).
   */
  readonly customFilter: string | null
  /** The current stage's rule, for the line under the controls. */
  readonly rule: Text | null
  /** The current stage's empty sentence. */
  readonly empty: Text | null
  /** The rows to draw, after the stage and every filter. */
  readonly rows: ReadonlyArray<TargetSnapshot>
  /** For the shown cap: the rows of the stage, the source's total, the rows the filters leave. */
  readonly loaded: number
  readonly total: number | null
  readonly matching: number | null
}

/** An accented letter and its plain form alike. */
const fold = (text: string): string => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")

/** Whether every word of `filter` is in the reference or the title of `target`. */
export const matchesFilter = (target: TargetSnapshot, filter: string): boolean => {
  const words = fold(filter)
    .split(/\s+/)
    .filter((word) => word !== "")
  if (words.length === 0) return true
  const haystack = fold(`${target.label} ${target.title} ${target.name}`)
  return words.every((word) => haystack.includes(word))
}

const literal = (text: string): Text => ({ literal: text })

/**
 * A stage's label for the `count` targets of its tab: a label that takes a `count` ("Ready" /
 * "Ready (plural)") gets the tab's, so that it agrees with the number beside it; any other is
 * kept.
 */
export const countedLabel = (label: Text, count: number): Text =>
  isTextKey(label) && label.params !== undefined && "count" in label.params
    ? { key: label.key, params: { ...label.params, count } }
    : label

/** Whether `target` passes the text `filter`: the frame's own rule, or the plugin's. */
export type FilterMatch = (target: TargetSnapshot, filter: string) => boolean

export const frameModel = ({
  kind,
  looks = {},
  pages,
  view,
  stage,
  block = null,
  filter,
  matches = matchesFilter,
  keep,
  narrowed = false,
  blocksIn = "stage",
  customFilter = null,
}: {
  readonly kind: TargetKindInfo | null
  /** The plugin's looks of the stages: icons and finer tones. */
  readonly looks?: Readonly<Record<string, StageLook>> | undefined
  readonly pages: ReadonlyArray<ViewPage>
  readonly view: string
  readonly stage: string | null
  readonly block?: string | null | undefined
  readonly filter: string
  /** The plugin's rule for the text filter (GitLab also reads the author); the frame's otherwise. */
  readonly matches?: FilterMatch | undefined
  /** The plugin's own controls (project, pipeline): a row they reject is not shown nor counted. */
  readonly keep?: ((target: TargetSnapshot) => boolean) | undefined
  /** Whether the plugin's controls narrow the rows now ("3 of 12"). */
  readonly narrowed?: boolean | undefined
  /**
   * `stage` (the rows of tabs): a block narrows the stage chosen, and the tabs count what it
   * leaves. `view` (the views' column): a block is a place of its own, beside the stages, counted
   * in the whole view; choosing it shows every stage, and the other counts stay as they are.
   */
  readonly blocksIn?: "stage" | "view" | undefined
  /**
   * A filter the person made (`FilterInfo.id`): only the rows that pass it (`TargetSummary.filters`)
   * are shown and counted, in every view.
   */
  readonly customFilter?: string | null | undefined
}): FrameModel => {
  const declared = kind?.views ?? []
  const applied =
    customFilter !== null && (kind?.filters ?? []).some((one) => one.id === customFilter)
      ? customFilter
      : null
  const infoOf = (id: string) => kind?.stages.find((one) => one.id === id)
  const isBlock = (id: string) => infoOf(id)?.block === true
  const page = pages.find((one) => one.view === view) ?? pages[0]
  const items = page?.items ?? []
  const texted = filter.trim() !== ""
  // Every filter but the stage and the block: what each tab counts.
  const passes = (item: TargetSnapshot) =>
    (applied === null || (item.filters ?? []).includes(applied)) &&
    (keep === undefined || keep(item)) &&
    (!texted || matches(item, filter))
  const stageModel = (id: string, count: number): FrameStageModel => {
    const info = infoOf(id)
    const look = looks[id]
    return {
      id,
      label: info === undefined ? literal(id) : countedLabel(info.label, count),
      ...(info === undefined ? {} : { rule: info.rule }),
      tone:
        look?.tone !== undefined
          ? TONE_OF_LOOK[look.tone]
          : info === undefined
            ? "neutral"
            : TONE_OF_STAGE[info.tone],
      icon: look?.icon,
      count,
      ...(info?.empty === undefined ? {} : { empty: info.empty }),
    }
  }
  const idsOf = (one: ViewPage) =>
    declared.find((info) => info.id === one.view)?.stages ?? [
      ...new Set(one.items.flatMap((item) => item.stages)),
    ]
  const blockIds = page === undefined ? [] : idsOf(page).filter(isBlock)
  const currentBlock = block !== null && blockIds.includes(block) ? block : null
  const inView = blocksIn === "view"
  // A view the person made shows only the stages its rows are at (and the one chosen).
  const shownIn = (one: ViewPage, chosen: string | null) => (model: FrameStageModel) =>
    declared.find((info) => info.id === one.view)?.custom !== true ||
    model.count > 0 ||
    (one === page && model.id === chosen)
  const groups = pages.map((one): FrameGroupModel => {
    const blocked = (item: TargetSnapshot) =>
      !inView && one === page && currentBlock !== null ? item.stages.includes(currentBlock) : true
    const passing = one.items.filter(passes)
    const left = passing.filter(blocked)
    return {
      id: one.view,
      label: declared.find((info) => info.id === one.view)?.label ?? literal(one.view),
      all: left.length,
      stages: idsOf(one)
        .filter((id) => !isBlock(id))
        .map((id) => stageModel(id, left.filter((item) => item.stages.includes(id)).length))
        .filter(shownIn(one, stage)),
      blocks: idsOf(one)
        .filter(isBlock)
        .map((id) => stageModel(id, passing.filter((item) => item.stages.includes(id)).length))
        .filter(shownIn(one, currentBlock)),
    }
  })
  const ids = page === undefined ? [] : idsOf(page)
  // In the views' column, a block chosen is the place shown: every stage of its view.
  const current =
    stage !== null && ids.includes(stage) && !isBlock(stage) && !(inView && currentBlock !== null)
      ? stage
      : null
  const atStage = current === null ? items : items.filter((item) => item.stages.includes(current))
  const kept = atStage.filter(passes)
  // In the views' column, a block chosen is a place: its rows, the block no filter on them.
  const placed = inView && currentBlock !== null
  const atPlace = placed ? atStage.filter((item) => item.stages.includes(currentBlock)) : atStage
  const blocks = inView
    ? (groups.find((group) => group.id === page?.view)?.blocks ?? [])
    : blockIds.map((id) => stageModel(id, kept.filter((item) => item.stages.includes(id)).length))
  const rows =
    currentBlock === null ? kept : kept.filter((item) => item.stages.includes(currentBlock))
  const filtered = texted || narrowed || applied !== null || (currentBlock !== null && !placed)
  // Its rule and its empty sentence are the block's, when the block is the place shown.
  const told = placed ? currentBlock : current
  const info = told === null ? undefined : infoOf(told)
  return {
    groups,
    view: page?.view ?? null,
    stage: current,
    blocks,
    block: currentBlock,
    customFilter: applied,
    rule: info?.rule ?? null,
    empty: info?.empty ?? null,
    rows,
    loaded: atPlace.length,
    total: filtered || current !== null || placed ? null : (page?.total ?? null),
    matching: filtered ? rows.length : null,
  }
}
