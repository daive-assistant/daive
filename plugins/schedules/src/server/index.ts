import {
  type CatalogSnapshot,
  type Issue,
  opensSessionOf,
  parseSubjectKey,
  Refused,
} from "@daive/sdk/contracts"
import { defineServerPlugin, Rules } from "@daive/sdk/server"
import { Clock, Effect, Layer, Stream } from "effect"
import { ScheduleMessages } from "../messages.ts"
import { ISSUE_CODES, nameFor, type ScheduleDocument, scheduleIssues } from "../shared/document.ts"
import type { Here } from "../shared/machine.ts"
import { SchedulesPlugin } from "../shared/plugin.ts"
import { type ScheduleEntry, ScheduleRpcs } from "../shared/rpcs.ts"
import { Machine } from "./application/Machine.ts"
import { ProposeTool } from "./application/ProposeTool.ts"
import { ScheduleRules } from "./application/ScheduleRules.ts"
import { entryOf, ScheduleStore } from "./application/ScheduleStore.ts"
import { localZone } from "./application/zone.ts"
import { entriesOf, momentOf } from "./domain/entries.ts"

export * from "./domain/entries.ts"
export * from "./domain/rules.ts"
export { entryOf, Machine, ProposeTool, ScheduleRules, ScheduleStore }

/** What the frequency bound reads of an action: whether it opens Claude; `null` when unknown now. */
const actionInfoOf = (
  catalog: CatalogSnapshot | null,
  action: string,
): { readonly opensSession: boolean } | null => {
  const subject = parseSubjectKey(action)
  if (catalog === null || subject === null) return null
  const known = catalog.launchables.some(
    (one) => one.subject.kind === subject.kind && one.subject.name === subject.name,
  )
  return known ? { opensSession: opensSessionOf(catalog.actionKinds, subject.kind) } : null
}

/** The refusal of a schedule with `issues`: a one-time run, too frequent, or else its problems. */
const refusalOf = (issues: ReadonlyArray<Issue>): Refused => {
  const has = (code: string) => issues.some((issue) => issue.code === code)
  if (has(ISSUE_CODES.once)) {
    return new Refused({ message: ScheduleMessages.text("refused.once"), issues })
  }
  if (has(ISSUE_CODES.tooOftenSession)) {
    return new Refused({
      message: ScheduleMessages.text("refused.tooOften", { what: "newSession" }),
      issues,
    })
  }
  if (has(ISSUE_CODES.tooOftenClaude)) {
    return new Refused({
      message: ScheduleMessages.text("refused.tooOften", { what: "opensClaude" }),
      issues,
    })
  }
  return new Refused({ message: ScheduleMessages.text("refused.invalid"), issues })
}

/** The schedules' RPCs: a hand over to the files, this machine and the rules. */
const Handlers = ScheduleRpcs.toLayer(
  Effect.gen(function* () {
    const store = yield* ScheduleStore
    const machine = yield* Machine
    const scheduleRules = yield* ScheduleRules
    const rules = yield* Rules

    /** `document` as `CreateSchedule` and `SaveSchedule` take it: refused when `scheduleIssues` refuses it. */
    const checked = (document: ScheduleDocument) =>
      Effect.gen(function* () {
        const issues = scheduleIssues(
          document,
          actionInfoOf(yield* scheduleRules.catalog, document.action),
          yield* localZone,
          yield* Clock.currentTimeMillis,
        )
        if (issues.length > 0) return yield* refusalOf(issues)
      })

    /** The entry of `name` as it is now, or `fallback` (what was just written). */
    const entryNow = (name: string, fallback: ScheduleEntry) =>
      Effect.map(scheduleRules.entries, (all) => all.find((one) => one.name === name) ?? fallback)

    const unknown = (name: string) =>
      new Refused({ message: ScheduleMessages.text("refused.unknown", { name }) })

    return ScheduleRpcs.of({
      WatchSchedules: () =>
        Stream.zipLatestAll(store.entries, machine.changes).pipe(
          Stream.map(([files, known]) => {
            const all = entriesOf(files, known, store.folder)
            return store.inGit ? all.map((entry) => ({ ...entry, inGit: true as const })) : all
          }),
        ),

      // This machine first, the file then: a cut between the two leaves a schedule whose file is
      // gone, which does nothing; the other way round would show mine as one of the repository's.
      CreateSchedule: ({ document }) =>
        scheduleRules.exclusive(
          Effect.gen(function* () {
            yield* checked(document)
            const now = yield* Clock.currentTimeMillis
            const taken = new Set([
              ...(yield* store.current).map((one) => one.name),
              ...Object.keys(yield* machine.current),
            ])
            const name = nameFor(document.label, taken)
            yield* machine.set(name, { on: true, from: now, when: momentOf(document.when) })
            // Refused (a write that failed), this machine forgets it again.
            const written = yield* store
              .write(name, document, null)
              .pipe(Effect.tapError(() => machine.forget(name)))
            return { ...written, here: (yield* machine.current)[name] ?? null }
          }),
        ),

      SaveSchedule: ({ name, document, base }) =>
        Effect.flatMap(
          scheduleRules.exclusive(
            Effect.gen(function* () {
              yield* checked(document)
              return yield* store.write(name, document, base)
            }),
          ),
          (written) => entryNow(name, written),
        ),

      SetScheduleHere: ({ name, on, from, workspace }) =>
        scheduleRules.exclusive(
          Effect.gen(function* () {
            const entry = (yield* scheduleRules.entries).find((one) => one.name === name)
            if (entry === undefined) return yield* unknown(name)
            const now = yield* Clock.currentTimeMillis
            const before = entry.here
            const here: Here = {
              on,
              from: from === "now" ? now : from,
              when: entry.document === null ? (before?.when ?? "") : momentOf(entry.document.when),
              ...(workspace !== undefined
                ? { workspace }
                : before?.workspace === undefined
                  ? {}
                  : { workspace: before.workspace }),
            }
            yield* machine.set(name, here)
          }),
        ),

      // The file, then the rule, then this machine: a cut leaves a schedule whose file is gone.
      DeleteSchedule: ({ name, base, forget }) =>
        scheduleRules.exclusive(
          Effect.gen(function* () {
            const entry = (yield* scheduleRules.entries).find((one) => one.name === name)
            if (entry === undefined) return yield* unknown(name)
            if (forget) {
              if (entry.state !== "gone") {
                return yield* new Refused({ message: ScheduleMessages.text("refused.changed") })
              }
            } else {
              if (entry.state === "gone") return yield* unknown(name)
              yield* store.remove(name, base)
            }
            yield* rules.remove(name)
            yield* machine.forget(name)
          }),
        ),
    })
  }),
)

/**
 * The server side of the schedules: the files of the project's schedules (`<project>/schedules/`),
 * what this machine knows of them (`machine.json`), and the core's rules they make. The first sync
 * is done while the layer is built, before the core's clock starts.
 */
export default defineServerPlugin(SchedulesPlugin, {
  layer: Layer.mergeAll(Handlers, ScheduleRules.follow, ProposeTool).pipe(
    Layer.provideMerge(ScheduleRules.layer),
    Layer.provideMerge(Layer.mergeAll(ScheduleStore.layer, Machine.layer)),
  ),
})
