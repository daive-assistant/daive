import {
  type CatalogSnapshot,
  fingerprint,
  isEnded,
  namedSchemasOf,
  Refused,
  type Run,
  type RunStepHead,
  type RunSummary,
  subjectKey,
  type TargetRef,
  type Value,
} from "@daive/sdk/contracts"
import { Catalog, Runs, Sessions } from "@daive/sdk/server"
import { Context, Effect, Layer, Option, Stream } from "effect"
import { WorkflowsMessages } from "../../messages.ts"
import { authorWriting } from "../../shared/author.ts"
import { BENCH_ITEMS } from "../../shared/bench.ts"
import { issuesOf } from "../../shared/check.ts"
import {
  allSteps,
  DOCUMENT_VERSION,
  followDocument,
  printDocument,
  type Step,
  type WorkflowDocument,
} from "../../shared/document.ts"
import { estimateOf, historyOf } from "../../shared/estimate.ts"
import { fatesOf } from "../../shared/fates.ts"
import { askEachTime } from "../../shared/keep.ts"
import type { AskEachTime, BenchState, From, Trace, WorkflowEntry } from "../../shared/rpcs.ts"
import { templateOf } from "../../shared/templates.ts"
import { defsOf, NAME, WORKFLOW_KIND, type WorkflowFile } from "../domain/defs.ts"
import { NO_TRACE, Traces } from "./Traces.ts"
import { DRAFT_PREFIX, draftActionName, editedOf, WorkflowDrafts } from "./WorkflowDrafts.ts"
import { WorkflowFiles } from "./WorkflowFiles.ts"
import { WriteApprovals } from "./WriteApprovals.ts"

export { BENCH_ITEMS } from "../../shared/bench.ts"

/** A workflow with no step yet: what « New » starts from. */
export const EMPTY_DOCUMENT: WorkflowDocument = { version: DOCUMENT_VERSION, label: "", steps: [] }

/** The bench's route of the draft `id`, as the core links to it (`ActionKind.editorOf`). */
export const benchRoute = (id: string): string => `/p/workflows/b/${encodeURIComponent(id)}`

/** A step id made from an action's name: lower case, digits and dashes, 40 at most. */
const stepIdOf = (name: string): string => {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40)
    .replace(/-+$/, "")
  return id === "" || ["input", "target", "item", "turn"].includes(id) ? "step" : id
}

/**
 * A workflow of one step, the run `run` did: its action on the same kinds of target, given what
 * the run was given. The bench adopts the run for it: nothing is run again.
 */
export const documentOfRun = (run: Run): { document: WorkflowDocument; step: string } => {
  const step = stepIdOf(run.subject.name)
  const kinds = [
    ...new Set(
      Object.values(run.targets)
        .flat()
        .map((one: TargetRef) => one.kind),
    ),
  ]
  const label = "literal" in run.label ? run.label.literal : run.subject.name
  const inputs: Record<string, Value> = { ...run.request.inputs }
  const action: Step = {
    id: step,
    kind: "action",
    action: subjectKey(run.subject),
    ...(Object.keys(inputs).length === 0 ? {} : { inputs }),
  }
  return {
    step,
    document: {
      version: DOCUMENT_VERSION,
      label,
      ...(kinds.length === 0 ? {} : { bindings: kinds.map((kind) => ({ kind })) }),
      steps: [action],
    },
  }
}

/** How many items each `each` had in a try, by its id: from the keys of its items' heads. */
export const countsOf = (
  document: WorkflowDocument,
  heads: ReadonlyMap<string, RunStepHead>,
): Readonly<Record<string, number>> => {
  const eaches = new Set(
    allSteps(document.steps).flatMap(({ step }) => (step.kind === "each" ? [step.id] : [])),
  )
  const counts: Record<string, number> = {}
  for (const key of heads.keys()) {
    for (const match of key.matchAll(/([a-z][a-z0-9-]*)\[(\d+)\]/g)) {
      const id = match[1] ?? ""
      if (!eaches.has(id)) continue
      counts[id] = Math.max(counts[id] ?? 0, Number(match[2]) + 1)
    }
  }
  return counts
}

/** What the next try does with each step, by its id: the engine's keeping, on the last try. */
export const benchFatesOf = (input: {
  readonly document: WorkflowDocument
  readonly catalog: CatalogSnapshot
  readonly trace: Trace
  readonly tried: { readonly run: string | null; readonly heads: ReadonlyMap<string, RunStepHead> }
}) => {
  const heads =
    input.trace.run !== null && input.tried.run === input.trace.run
      ? input.tried.heads
      : new Map<string, RunStepHead>()
  return fatesOf({
    document: input.document,
    catalog: input.catalog,
    heads,
    // The run adopted stands for its step until a try kept it in its own journal.
    adopt: input.trace.run === null ? input.trace.adopt : {},
  })
}

const refused = (message: ReturnType<typeof WorkflowsMessages.text>) => new Refused({ message })

/**
 * The bench: a draft of a workflow tried on real data, step by step. The one door is `open`, which
 * gives the draft already open on a workflow and makes the draft whose id the page chose
 * otherwise; `watch` tells the draft with what its last try did and what the next one will do;
 * `keep` saves it once in the project's workflows.
 */
export class Bench extends Context.Service<
  Bench,
  {
    readonly open: (id: string, from: From) => Effect.Effect<{ readonly id: string }, Refused>
    readonly watch: (id: string) => Stream.Stream<BenchState, Refused>
    readonly write: (
      id: string,
      document: WorkflowDocument,
      base: string | null,
    ) => Effect.Effect<
      { readonly digest: string; readonly issues: WorkflowEntry["issues"] },
      Refused
    >
    readonly keep: (input: {
      readonly id: string
      readonly name: string
      readonly label: string
      readonly ask: ReadonlyArray<AskEachTime>
    }) => Effect.Effect<WorkflowEntry, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-workflows/Bench") {
  static readonly layer = Layer.effect(
    Bench,
    Effect.gen(function* () {
      const drafts = yield* WorkflowDrafts
      const files = yield* WorkflowFiles
      const traces = yield* Traces
      const catalog = yield* Catalog
      const runs = yield* Runs
      const sessions = yield* Sessions
      const approvals = yield* WriteApprovals

      const snapshotNow = Stream.runHead(catalog.changes).pipe(
        Effect.flatMap((found) =>
          Option.isSome(found)
            ? Effect.succeed(found.value)
            : Effect.fail(refused(WorkflowsMessages.text("run.noCopy"))),
        ),
      )
      const filesNow = Effect.map(Stream.runHead(files.files), (found) =>
        Option.getOrElse(found, () => []),
      )

      /** The workflow `name` of the project, read: refused when there is none, or it does not read. */
      const workflowNamed = (name: string) =>
        Effect.gen(function* () {
          const found = (yield* filesNow).find((one) => one.name === name)
          if (found === undefined) {
            return yield* refused(WorkflowsMessages.text("refused.unknown", { name }))
          }
          if (found.document === null) {
            return yield* refused(WorkflowsMessages.text("refused.unreadable", { name }))
          }
          return found.document
        })

      /** The last ended run of the workflow `name`: the first try of its bench keeps from it. */
      const lastRunOf = (name: string) =>
        runs
          .list({ subject: `${WORKFLOW_KIND}:${name}`, limit: 20 })
          .pipe(
            Effect.map(
              (all) =>
                all
                  .filter((one: RunSummary) => isEnded(one.status))
                  .toSorted((a, b) => (b.endedAt ?? b.updatedAt) - (a.endedAt ?? a.updatedAt))[0]
                  ?.id ?? null,
            ),
          )

      const make = (id: string, document: WorkflowDocument, origin: string | null, trace: Trace) =>
        Effect.gen(function* () {
          yield* drafts.create({ id, document, origin })
          if (trace !== NO_TRACE) yield* traces.write(id, trace)
          return { id }
        })

      const open = Effect.fn("workflows.Bench.open")(function* (id: string, from: From) {
        // Asked twice (an answer that never came back): the draft made the first time.
        if (Option.isSome(yield* Effect.option(drafts.drafts.read(id)))) return { id }
        const listed = yield* drafts.drafts.list
        const openOn = (name: string) => listed.find((one) => editedOf(one.origin) === name)
        switch (from._tag) {
          case "Nothing":
            return yield* make(id, EMPTY_DOCUMENT, null, NO_TRACE)
          case "Workflow": {
            const already = openOn(from.name)
            if (already !== undefined) return { id: already.id }
            const document = yield* workflowNamed(from.name)
            const run = yield* lastRunOf(from.name)
            return yield* make(id, document, `workflow:${from.name}`, { ...NO_TRACE, run })
          }
          case "Copy": {
            const document = yield* workflowNamed(from.name)
            return yield* make(id, document, `copy:${from.name}`, NO_TRACE)
          }
          case "Template": {
            const template = templateOf(from.id)
            if (template === undefined) {
              return yield* refused(WorkflowsMessages.text("refused.template", { id: from.id }))
            }
            return yield* make(id, template.document, `template:${from.id}`, NO_TRACE)
          }
          case "Run": {
            const run = yield* runs
              .get(from.run)
              .pipe(
                Effect.mapError(() =>
                  refused(WorkflowsMessages.text("refused.noRun", { run: from.run })),
                ),
              )
            if (!isEnded(run.status)) {
              return yield* refused(WorkflowsMessages.text("refused.runNotEnded"))
            }
            if (run.subject.kind === WORKFLOW_KIND) {
              const name = run.subject.name
              // A try of a bench: that bench, while it is there.
              if (name.startsWith(DRAFT_PREFIX)) {
                const bench = name.slice(DRAFT_PREFIX.length)
                if (Option.isSome(yield* Effect.option(drafts.drafts.read(bench)))) {
                  return { id: bench }
                }
              }
              // A run of a workflow of mine: its bench, starting again from that run.
              const already = openOn(name)
              if (already !== undefined) return { id: already.id }
              const document = yield* workflowNamed(name)
              return yield* make(id, document, `workflow:${name}`, { ...NO_TRACE, run: run.id })
            }
            // Any other run: a workflow of its one step, the run adopted for it.
            const made = documentOfRun(run)
            return yield* make(id, made.document, `run:${run.id}`, {
              ...NO_TRACE,
              adopt: { [made.step]: run.id },
            })
          }
        }
      })

      /** Changes to what the bench tells of runs: the averages, and a try that ended. */
      const runsTold = runs.changes.pipe(
        Stream.map((all) => {
          const history = historyOf(all)
          const ended = all.filter((one) => isEnded(one.status)).length
          return { history, key: `${ended}|${JSON.stringify([...history])}` }
        }),
        Stream.changesWith((a, b) => a.key === b.key),
      )

      const stateOf = (
        id: string,
        draftFile: WorkflowFile,
        project: ReadonlyArray<WorkflowFile>,
        snapshot: CatalogSnapshot,
        history: ReadonlyMap<string, number>,
      ) =>
        Effect.gen(function* () {
          const listed = yield* drafts.drafts.list
          const of = editedOf(listed.find((one) => one.id === id)?.origin ?? null)
          const defs = defsOf(
            [...project.filter((one) => one.name !== draftFile.name), draftFile],
            snapshot,
          )
          const found = defs.find((one) => one.entry.name === draftFile.name)
          const entry: WorkflowEntry = {
            ...(found?.entry ?? {
              name: draftFile.name,
              document: null,
              issues: [],
              digest: draftFile.digest,
              file: draftFile.file,
              updatedAt: draftFile.updatedAt,
              draft: null,
              lastCostUsd: null,
            }),
            draft: id,
          }
          const trace = yield* traces.read(id)
          const tried = yield* traces.tried(id)
          const document = entry.document
          const fates =
            document === null ? {} : benchFatesOf({ document, catalog: snapshot, trace, tried })
          const counts = document === null ? {} : countsOf(document, tried.heads)
          // The next try reads whole lists only when the last one did.
          const whole = trace.items === null && Object.keys(counts).length > 0
          const estimateUsd =
            document === null
              ? null
              : estimateOf(document, history, {
                  fates,
                  items: whole ? null : BENCH_ITEMS,
                  counts,
                })
          const state: BenchState = {
            _tag: "Bench",
            id,
            of,
            entry,
            trace,
            fates,
            estimateUsd,
          }
          return state
        })

      const watch = (id: string): Stream.Stream<BenchState, Refused> =>
        Stream.zipLatestAll(drafts.drafts.watch(id), files.files, catalog.changes, runsTold).pipe(
          Stream.mapEffect(([event, project, snapshot, told]) =>
            event._tag === "Gone"
              ? Effect.succeed<BenchState>({ _tag: "Gone", savedAs: event.savedAs })
              : drafts
                  .read(id)
                  .pipe(
                    Effect.flatMap((draftFile) =>
                      stateOf(id, draftFile, project, snapshot, told.history),
                    ),
                  ),
          ),
          Stream.takeUntil((state) => state._tag === "Gone"),
        )

      const write = Effect.fn("workflows.Bench.write")(function* (
        id: string,
        document: WorkflowDocument,
        base: string | null,
      ) {
        const digest = yield* drafts.write(id, document, base)
        const snapshot = yield* snapshotNow
        const now = followDocument(document, namedSchemasOf(snapshot))
        return { digest, issues: issuesOf(draftActionName(id), now, snapshot) }
      })

      const keep = Effect.fn("workflows.Bench.keep")(function* (input: {
        readonly id: string
        readonly name: string
        readonly label: string
        readonly ask: ReadonlyArray<AskEachTime>
      }) {
        const { id, name } = input
        if (!NAME.test(name) || name.startsWith(DRAFT_PREFIX)) {
          return yield* refused(WorkflowsMessages.text("refused.name", { name }))
        }
        const draftFile = yield* drafts.read(id)
        if (draftFile.document === null) {
          return yield* refused(WorkflowsMessages.text("refused.notWorkflow"))
        }
        const listed = yield* drafts.drafts.list
        const of = editedOf(listed.find((one) => one.id === id)?.origin ?? null)
        const project = yield* filesNow
        if (name !== of && project.some((one) => one.name === name)) {
          return yield* refused(WorkflowsMessages.text("refused.taken", { name }))
        }
        const snapshot = yield* snapshotNow
        const asked = askEachTime(draftFile.document, input.ask, snapshot)
        if (asked.unknown.length > 0) {
          const [step = "", inputName = ""] = (asked.unknown[0] ?? "").split(".")
          return yield* refused(
            WorkflowsMessages.text("refused.askUnknown", { step, input: inputName }),
          )
        }
        const allows = (asked.document.writes ?? []).length > 0
        // My save approves them with the whole document: never one Claude is still changing.
        if (allows && authorWriting(yield* sessions.list, id)) {
          return yield* refused(WorkflowsMessages.text("refused.authorWriting"))
        }
        const label = input.label.trim()
        const document: WorkflowDocument = {
          ...asked.document,
          label: label === "" ? asked.document.label : label,
        }
        const saved = yield* drafts.drafts.promote(id, () =>
          Effect.map(files.save(name, document), () => ({
            savedAs: name,
            cwd: files.folder,
            label: name,
            href: `/p/workflows/w/${encodeURIComponent(name)}`,
            title: document.label.trim() || name,
          })),
        )
        // As it is read from now on: with the schemas it refers to as they are.
        if (allows) {
          yield* approvals.approve(name, followDocument(document, namedSchemasOf(snapshot)))
        }
        yield* traces.forget(id)
        const text = printDocument(document)
        const file: WorkflowFile = {
          name: saved.savedAs,
          file: `${files.folder}/${name}.json`,
          digest: fingerprint(text),
          updatedAt: Date.now(),
          document,
          unreadable: null,
        }
        const defs = defsOf([...project.filter((one) => one.name !== name), file], snapshot)
        const found = defs.find((one) => one.entry.name === name)
        if (found === undefined) {
          return yield* refused(WorkflowsMessages.text("refused.unknown", { name }))
        }
        return found.entry
      })

      const discard = Effect.fn("workflows.Bench.discard")(function* (id: string) {
        yield* drafts.discard(id)
        yield* traces.forget(id)
      })

      return Bench.of({ open, watch, write, keep, discard })
    }),
  )
}
