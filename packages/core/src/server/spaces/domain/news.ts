import {
  type DaiveEvent,
  type LabelledRef,
  type RunSummary,
  SPACE_LIMITS,
  type SpaceNews,
  type SpaceTarget,
  type TargetRef,
  type Text,
  targetKey,
} from "@daive/sdk/contracts"

/** The core's events about the targets of a space. */
export const SPACE_EVENTS = {
  arrived: "core.space.arrived",
  moved: "core.space.moved",
  left: "core.space.left",
} as const

/** The events of the runs a space tells: what starts, ends or waits for me. */
const RUN_EVENTS: ReadonlySet<string> = new Set([
  "core.run.started",
  "core.run.waitingForMe",
  "core.run.succeeded",
  "core.run.failed",
  "core.run.cancelled",
  "core.run.interrupted",
])

/** How close to a plugin's own event what the space saw of the same target says nothing more. */
const SAME_NEWS_MS = 2 * 60_000

const isSpaceEvent = (name: string): boolean => name.startsWith("core.space.")

/** Whether a space may tell the event: about a target, or a run's own moments. */
export const isTellable = (event: DaiveEvent): boolean =>
  isSpaceEvent(event.name) ||
  RUN_EVENTS.has(event.name) ||
  (event.entity !== undefined && !event.name.startsWith("core."))

/** A target the data of an event names, as it was labelled then. */
const targetIn = (event: DaiveEvent): LabelledRef | null => {
  const value = event.data.target
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const { kind, id, label } = value as Partial<LabelledRef>
  return typeof kind === "string" && typeof id === "string" && typeof label === "string"
    ? { kind, id, label }
    : null
}

/** What an event of a space says it happened to. */
export const aboutOf = (event: DaiveEvent): TargetRef | null =>
  event.entity ?? (isSpaceEvent(event.name) ? targetIn(event) : null)

/**
 * What happened in the space `id`, the newest first, among `events` (the oldest first): what its
 * plugins told of its targets (one that left it included, since its own news says when), its runs'
 * moments, and what the space saw itself, left out when a plugin told of the same target at that
 * moment. An event whose kind nobody declares now is left out. Pure.
 */
export const newsOf = (
  events: ReadonlyArray<DaiveEvent>,
  space: {
    readonly id: string
    readonly targets: ReadonlyArray<SpaceTarget>
    readonly runs: ReadonlyArray<RunSummary>
    readonly labelOf: (name: string) => Text | null
  },
): ReadonlyArray<SpaceNews> => {
  const targets = new Map(space.targets.map((one) => [targetKey(one.target.ref), one.target]))
  const runs = new Map(space.runs.map((run) => [run.id, run]))
  const own = events.filter((event) => isSpaceEvent(event.name) && event.data.space === space.id)
  /** What was here and left, by key: as it was named then. */
  const gone = new Map(
    own.flatMap((event) => {
      const ref = targetIn(event)
      return ref === null || targets.has(targetKey(ref)) ? [] : [[targetKey(ref), ref] as const]
    }),
  )
  const told = new Map<string, Array<number>>()
  for (const event of events) {
    if (event.entity === undefined || isSpaceEvent(event.name)) continue
    const key = targetKey(event.entity)
    told.set(key, [...(told.get(key) ?? []), event.at])
  }
  const news: Array<SpaceNews> = []
  for (const event of events.toReversed()) {
    if (news.length >= SPACE_LIMITS.news) break
    const label = space.labelOf(event.name)
    if (label === null) continue
    const common = { id: event.id, at: event.at, name: event.name, label }
    if (RUN_EVENTS.has(event.name)) {
      const run = runs.get(event.scope?.run ?? "")
      if (run === undefined) continue
      news.push({ ...common, target: null, run: { id: run.id, label: run.label }, stage: null })
      continue
    }
    const about = aboutOf(event)
    if (about === null) continue
    const key = targetKey(about)
    if (isSpaceEvent(event.name)) {
      if (event.data.space !== space.id) continue
      const near = told.get(key)?.some((at) => Math.abs(at - event.at) < SAME_NEWS_MS) === true
      if (near && event.name !== SPACE_EVENTS.arrived) continue
    }
    const now = targets.get(key)
    const then = gone.get(key)
    if (now === undefined && then === undefined) continue
    const stage = event.data.stage
    news.push({
      ...common,
      target:
        now === undefined
          ? { ref: { ...about, label: then?.label ?? about.id }, title: "", href: null }
          : { ref: { ...about, label: now.label }, title: now.title, href: now.href },
      run: null,
      stage: event.name === SPACE_EVENTS.moved && typeof stage === "string" ? stage : null,
    })
  }
  return news
}

/**
 * What of `events` is about the space `id`: the space's own news, and what a plugin told of one of
 * its targets, whose label of now goes in the event's data. The space's own news of a target a
 * plugin told of among `events` is left out. Pure.
 */
export const heardIn = (
  events: ReadonlyArray<DaiveEvent>,
  id: string,
  targets: ReadonlyArray<SpaceTarget>,
): ReadonlyArray<DaiveEvent> => {
  const labels = new Map(
    targets.map(({ target }) => [targetKey(target.ref), { ...target.ref, label: target.label }]),
  )
  const told = new Set(
    events.flatMap((event) => (event.entity === undefined ? [] : [targetKey(event.entity)])),
  )
  return events.flatMap((event) => {
    const about = aboutOf(event)
    if (about === null) return []
    if (isSpaceEvent(event.name)) {
      return event.data.space === id && !told.has(targetKey(about)) ? [event] : []
    }
    const target = labels.get(targetKey(about))
    return target === undefined ? [] : [{ ...event, data: { ...event.data, target } }]
  })
}

/** One change of a target of a space between two looks. */
export interface Change {
  readonly name: (typeof SPACE_EVENTS)[keyof typeof SPACE_EVENTS]
  readonly target: LabelledRef
  readonly stage: string | null
  readonly was: string | null
}

/** What a look at a space keeps to be compared with the next one: each target's label and stage. */
export type Look = ReadonlyMap<
  string,
  { readonly target: LabelledRef; readonly stage: string | null }
>

export const lookOf = (targets: ReadonlyArray<SpaceTarget>): Look =>
  new Map(
    targets.map(({ target }) => [
      targetKey(target.ref),
      { target: { ...target.ref, label: target.label }, stage: target.stages[0] ?? null },
    ]),
  )

/** What changed between two looks: what arrived, moved to another stage, or left. Pure. */
export const changesOf = (before: Look, after: Look): ReadonlyArray<Change> => [
  ...[...after].flatMap(([key, { target, stage }]): ReadonlyArray<Change> => {
    const was = before.get(key)
    if (was === undefined) return [{ name: SPACE_EVENTS.arrived, target, stage, was: null }]
    // Without a stage before, it was only not read yet: nothing moved.
    return was.stage === null || was.stage === stage
      ? []
      : [{ name: SPACE_EVENTS.moved, target, stage, was: was.stage }]
  }),
  ...[...before].flatMap(([key, { target, stage }]) =>
    after.has(key) ? [] : [{ name: SPACE_EVENTS.left, target, stage, was: null }],
  ),
]
