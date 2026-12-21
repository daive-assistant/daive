import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, sandboxClient, until } from "@daive/sandbox/testing"
import {
  type AskWait,
  type CatalogSnapshot,
  type ConfirmWait,
  isEnded,
  NO_CHOICES,
  plan,
  type Reuse,
  type Run,
  type RunStepHead,
  subjectKey,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { Effect, FileSystem } from "effect"
import { printDocument, type WorkflowDocument } from "../../src/shared/document.ts"

/** The project of these tests: the agents, GitLab and this plugin. */
export const PROJECT = fileURLToPath(new URL("./team", import.meta.url))

/** `team/api!42` of the GitLab sandbox's fake, as the catalog names it. */
export const MERGE_REQUEST = { kind: "gitlab.merge_request", id: "1042" } as const

/** `body` on the sandbox of the project, seeded `ready`, on `home` (a temporary one by default). */
export const onReady = <A, E, R>(body: Effect.Effect<A, E, R>, home?: string) =>
  body.pipe(
    Effect.provide(
      SandboxTestApp({
        project: PROJECT,
        seed: "ready",
        vault: "file",
        ...(home === undefined ? {} : { home }),
      }),
    ),
    Effect.scoped,
  )

/** `body` given a home of its own, on which it may start the sandbox more than once. */
export const withHome = <A, E, R>(body: (home: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* body(yield* fs.makeTempDirectoryScoped({ prefix: "daive-workflows-test-" }))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The home of the running sandbox. */
export const homeOf = Effect.map(
  Effect.flatMap(sandboxClient, (sandbox) => sandbox.ListSandboxInfo()),
  (info) => info.home,
)

/** Where my workflow `name` is, in the sandbox's authored folder (never a project). */
export const workflowFile = (home: string, name: string) =>
  join(home, "authored", "workflows", `${name}.json`)

/** Writes my workflow `name`, as I would have saved it. */
export const place = (home: string, name: string, document: WorkflowDocument) => {
  mkdirSync(join(home, "authored", "workflows"), { recursive: true })
  writeFileSync(workflowFile(home, name), printDocument(document))
}

export const remove = (home: string, name: string) => rmSync(workflowFile(home, name))

/** The catalog once it offers the workflow `name` with no problem. */
export const offered = (name: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    return yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some(
        (one) => subjectKey(one.subject) === `workflow:${name}` && one.issues.length === 0,
      ),
    )
  })

/** `team/api!42`, once the GitLab plugin's first read has ended. */
const mergeRequestRead = Effect.gen(function* () {
  const core = yield* coreClient
  return yield* until(
    core.WatchTargets({ refs: [MERGE_REQUEST] }),
    (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
  )
})

/** The catalog once it offers the bench `id`'s draft, as an action I alone launch, with no problem. */
export const offeredDraft = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    return yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.unlisted.some(
        (one) => subjectKey(one.subject) === `workflow:draft-${id}` && one.issues.length === 0,
      ),
    )
  })

/**
 * Launches the workflow `name` on `team/api!42`, as the launch dialog does (with `reuse`, as the
 * bench does): its run's id. `draft`: `name` is a bench's draft, launched as its buttons do.
 */
export const launch = (name: string, reuse?: Reuse, draft = false) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const key = draft ? `workflow:draft-${name}` : `workflow:${name}`
    const snapshot = draft ? yield* offeredDraft(name) : yield* offered(name)
    const launchable = (draft ? snapshot.unlisted : snapshot.launchables).find(
      (one) => subjectKey(one.subject) === key,
    )
    if (launchable === undefined) return yield* Effect.die("the workflow is not launchable")
    const targets = yield* mergeRequestRead
    const planned = plan({
      launchable,
      targets: targets.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* until(core.WatchWorkspaces(), (all) => all.length > 0),
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const request = reuse === undefined ? planned.request : { ...planned.request, reuse }
    return (yield* core.Launch({ request })).run.id
  })

/** The run `id` once `test` holds. */
export const runWhen = (id: string, test: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (core) => until(core.WatchRun({ id }), test))

export const ended = (id: string) => runWhen(id, (run) => isEnded(run.status))

const isAsk = (wait: Run["waits"][number]): wait is AskWait => wait._tag === "Ask"
const isCard = (wait: Run["waits"][number]): wait is ConfirmWait => wait._tag === "Confirm"

/** The question `id` of the run, once it asks it unanswered. */
export const question = (run: string, id: string) =>
  Effect.gen(function* () {
    const found = yield* runWhen(
      run,
      (it) =>
        isEnded(it.status) ||
        it.waits.some((wait) => isAsk(wait) && wait.id === `ask:${id}` && wait.answer === null),
    )
    const wait = found.waits.find(isAsk)
    if (wait === undefined)
      return yield* Effect.die(`The run ended ${found.status} without asking.`)
    return wait
  })

export const answer = (run: string, id: string, choice: string) =>
  Effect.flatMap(coreClient, (core) =>
    core.AnswerWait({ run, wait: `ask:${id}`, answer: { _tag: "Ask", choice, values: {} } }),
  )

/** The write card the run waits on, once it does: another than `after`, when given. */
export const card = (run: string, after?: ConfirmWait) =>
  Effect.gen(function* () {
    const fresh = (wait: Run["waits"][number]): wait is ConfirmWait =>
      isCard(wait) && wait.id !== after?.id
    const found = yield* runWhen(run, (it) => isEnded(it.status) || it.waits.some(fresh))
    const wait = found.waits.find(fresh)
    if (wait === undefined)
      return yield* Effect.die(`The run ended ${found.status} without a card.`)
    return wait
  })

export const allow = (run: string, wait: ConfirmWait) =>
  Effect.flatMap(coreClient, (core) =>
    core.AnswerWait({ run, wait: wait.id, answer: { _tag: "Confirm", allow: true } }),
  )

/** The comments the fake GitLab took, in order. */
export const commentsPosted = Effect.gen(function* () {
  const sandbox = yield* sandboxClient
  const writes = yield* sandbox.ListFakeWrites({ plugin: "gitlab" })
  return writes.filter((one) => one.kind === "merge_request.note")
})

/** The step journal of `run`, under `home`. */
const journalOf = (home: string, run: string) => join(home, "runs", `${run}.steps.jsonl`)

/** The last head of the step `key` in the journal of `run`, as it is on disk. */
export const headOnDisk = (home: string, run: string, key: string): RunStepHead | undefined =>
  readFileSync(journalOf(home, run), "utf8")
    .split("\n")
    .flatMap((line) => {
      if (line === "") return []
      const parsed = JSON.parse(line) as { key: string; head?: RunStepHead }
      return parsed.key === key && parsed.head !== undefined ? [parsed.head] : []
    })
    .at(-1)

/** Writes a head in the journal of `run` while the server is closed, as a cut would leave it. */
export const putOnDisk = (home: string, run: string, head: RunStepHead) =>
  appendFileSync(journalOf(home, run), `${JSON.stringify({ v: 1, key: head.key, head })}\n`)
