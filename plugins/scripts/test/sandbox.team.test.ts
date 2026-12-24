import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  type AutomationsView,
  type CatalogSnapshot,
  CORE_SOURCE,
  type ConfirmWait,
  type Firing,
  isEnded,
  NO_CHOICES,
  newDraftId,
  plan,
  type Run,
  type Session,
  type SessionEntry,
  seenOf,
  subjectKey,
  type TargetLookup,
  type Value,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Option, Path, Schema, Stream } from "effect"
import sandbox, {
  COUNT_OPEN,
  folderOf,
  LIST_TARGETS,
  READY_FOR_REVIEW,
  REVIEW_AND_TELL,
  SUMMARIZE,
  SUMMARY,
  seededScripts,
} from "../src/sandbox/index.ts"
import {
  digestOfFingerprints,
  folderDigestOf,
  sha256,
} from "../src/server/application/folderFiles.ts"
import { APPROVALS_FILE, ApprovalsFile } from "../src/server/domain/approvals.ts"
import { scriptJsonOf, scriptTsconfigOf } from "../src/server/domain/scriptFolder.ts"
import { fingerprintsOfTexts } from "../src/shared/folderDigest.ts"
import { scriptFileIssues } from "../src/shared/issues.ts"
import { ScriptsPlugin } from "../src/shared/plugin.ts"
import type { ScriptDraftState } from "../src/shared/rpcs.ts"
import type { ScriptFile, ScriptInfo } from "../src/shared/script.ts"
import { Probe } from "./fixtures/probe/src/shared/plugin.ts"

// The real app and real processes of Node: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

/** The team's project: the agents, GitLab and Scripts plugins, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("../../../examples/team", import.meta.url))

/** The same plugins, and Probe, whose trigger launches a script alone. */
const WITH_PROBE = fileURLToPath(new URL("./fixtures/team", import.meta.url))

/** `team/api!42` of the GitLab sandbox's fake, as the catalog names it. */
const MERGE_REQUEST = { kind: "gitlab.merge_request", id: "1042" } as const

/** The test `body` on the sandbox of `project`, seeded `ready`, on a home of its own. */
const onReady = <A, E, R>(body: Effect.Effect<A, E, R>, project = PROJECT) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project, seed: "ready" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** `team/api!42`, once the GitLab plugin's first read has ended. */
const mergeRequestRead = Effect.gen(function* () {
  const core = yield* coreClient
  return yield* until(
    core.WatchTargets({ refs: [MERGE_REQUEST] }),
    (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
  )
})

/** The catalog once it offers the script `name` with no problem: its kind of target is there. */
const offered = (name: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    return yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some(
        (one) => subjectKey(one.subject) === `script:${name}` && one.issues.length === 0,
      ),
    )
  })

/**
 * The catalog once it shows that the folder of the script `name` is no longer as I approved it: a
 * launch planned before is refused, its script having changed since.
 */
const changedSeen = (name: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    return yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some(
        (one) => subjectKey(one.subject) === `script:${name}` && one.waitsAlone !== undefined,
      ),
    )
  })

/** The workspace `api` the core's `ready` seed adds, as a target. */
const workspaceRead = Effect.gen(function* () {
  const core = yield* coreClient
  const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
  return yield* core.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace?.id ?? "" }] })
})

/**
 * Launches the script `name` on the targets `found` reads (`team/api!42`, or a workspace), with
 * `inputs`, as the launch dialog does: its run's id.
 */
const launch = <E, R>(
  name: string,
  found: Effect.Effect<ReadonlyArray<TargetLookup>, E, R>,
  inputs: Readonly<Record<string, Value>> = {},
) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const snapshot = yield* offered(name)
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === `script:${name}`,
    )
    if (launchable === undefined) return yield* Effect.die("the script is not launchable")
    const targets = yield* found
    const planned = plan({
      launchable,
      targets: targets.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* until(core.WatchWorkspaces(), (all) => all.length > 0),
      reads: {},
      choices: { ...NO_CHOICES, inputs },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* core.Launch({ request: planned.request })).run.id
  })

/** The run `id`, once it ended. */
const ended = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    return yield* until(core.WatchRun({ id }), (run: Run) => isEnded(run.status))
  })

/** The card the run `id` waits on, once it does. */
const cardOf = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const isCard = (wait: Run["waits"][number]): wait is ConfirmWait => wait._tag === "Confirm"
    const run = yield* until(
      core.WatchRun({ id }),
      (it: Run) => it.waits.some(isCard) || isEnded(it.status),
    )
    const card = run.waits.find(isCard)
    if (card === undefined) return yield* Effect.die(`The run ended ${run.status} without asking.`)
    return card
  })

const answer = (run: string, card: ConfirmWait, allow: boolean) =>
  Effect.flatMap(coreClient, (core) =>
    core.AnswerWait({ run, wait: card.id, answer: { _tag: "Confirm", allow } }),
  )

/** What the run `id` logged. */
const logOf = (id: string) =>
  Effect.flatMap(coreClient, (core) =>
    core.WatchRunLog({ id, from: 0 }).pipe(
      Stream.runHead,
      Effect.timeoutOption("3 seconds"),
      Effect.map((chunk) => Option.getOrUndefined(Option.flatten(chunk))?.text ?? ""),
    ),
  )

/** The lines Daive wrote itself in the log of the run `id`: one per write. */
const daiveLinesOf = (id: string) =>
  Effect.map(logOf(id), (log) => log.split("\n").filter((line) => line.startsWith("[daive] write")))

/** What the fake GitLab took, the latest first, as `[kind, body]`. */
const gitlabWrites = Effect.gen(function* () {
  const sandbox = yield* sandboxClient
  const writes = yield* sandbox.ListFakeWrites({ plugin: "gitlab" })
  return writes.map((one) => [one.kind, one.body] as const)
})

/** The approvals file of the plugin, under `home`, as it is on disk now. */
const approvalsOn = (home: string) =>
  Schema.decodeUnknownSync(ApprovalsFile)(
    JSON.parse(readFileSync(join(home, "data", "scripts", APPROVALS_FILE), "utf8")),
  )

describe("the scripts plugin in the sandbox", () => {
  it("seeds four scripts with no problem, as Daive's editor saves them, and plays the question", () => {
    const scripts = seededScripts()
    assert.deepStrictEqual(
      scripts.map((one) => one.name),
      ["review-and-tell", "summarize", "list-targets", "ready-for-review"],
    )
    for (const script of scripts) {
      assert.deepStrictEqual(scriptFileIssues(script.name, script.file), [], script.name)
      const folder = folderOf(script)
      assert.strictEqual(folder["script.json"], scriptJsonOf(script.file), script.name)
      assert.strictEqual(folder["tsconfig.json"], scriptTsconfigOf(script.name), script.name)
      assert.strictEqual(folder["script.ts"], script.code, script.name)
    }
    // Three bind to a merge request: launched on one, or by a rule on one. The third is launched
    // on a workspace, and needs neither Claude nor GitLab.
    assert.deepStrictEqual(
      scripts.map((one) => one.file.bindings),
      [
        [{ kind: MERGE_REQUEST.kind }],
        [{ kind: MERGE_REQUEST.kind }],
        [],
        [{ kind: MERGE_REQUEST.kind }],
      ],
    )
    // One declares the writes it makes without asking once approved; the others declare none.
    assert.deepStrictEqual(
      scripts.map((one) => one.file.writes ?? []),
      [[], [], [], ["gitlab.add_labels", "gitlab.post_comment"]],
    )
    // The program of section « a script calls an agent »: the agent, its wait, the notice.
    assert.include(REVIEW_AND_TELL.code, 'from "daive:gitlab"')
    assert.include(REVIEW_AND_TELL.code, '{ kind: "agent", name: "review" }')
    assert.include(REVIEW_AND_TELL.code, "runs.wait(run.id")
    assert.include(REVIEW_AND_TELL.code, "notify(")
    // The question of « Summarize » is played by a conversation of its action, which answers it.
    const played = (sandbox.conversations ?? []).find(
      (one) => one.plays?.action === `script:${SUMMARIZE.name}`,
    )
    assert.deepStrictEqual(played?.turns, [[{ _tag: "Say", text: SUMMARY }]])
  })

  it.live(
    "writes `ready`'s scripts in my scripts, never in the project, and approves each as written",
    () =>
      onReady(
        Effect.gen(function* () {
          const scripts = yield* pluginClient(ScriptsPlugin)
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          // Those of this plugin's seed: other plugins of the project write some as mine too.
          const seeds = new Set<string>(seededScripts().map((one) => one.name))
          const listed = yield* until(
            Stream.map(scripts.WatchScripts(), (all: ReadonlyArray<ScriptInfo>) =>
              all.filter((one) => seeds.has(one.name)),
            ),
            (mine) => mine.length === 4,
          )
          assert.deepStrictEqual(
            listed.map((one) => [one.name, one.issues.length]),
            [
              ["list-targets", 0],
              ["ready-for-review", 0],
              ["review-and-tell", 0],
              ["summarize", 0],
            ],
          )
          // Under the sandbox's home, never in the project.
          const folder = join(home, "authored", "scripts", "summarize")
          assert.isTrue(existsSync(join(folder, "script.ts")))
          assert.isFalse(existsSync(join(PROJECT, "scripts")))
          // Approved as each folder is: the digest the plugin reads of it, every file of it.
          const approvals = approvalsOn(home)
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          for (const script of listed) {
            const approval = approvals.scripts[script.name]
            assert.strictEqual(approval?.digest, script.digest, script.name)
            assert.deepStrictEqual(
              approval?.files.map((one) => one.path),
              ["script.json", "script.ts"],
              script.name,
            )
            const seeded = seededScripts().find((one) => one.name === script.name)
            assert.strictEqual(
              digestOfFingerprints(
                fingerprintsOfTexts(seeded === undefined ? {} : folderOf(seeded), sha256),
              ),
              script.digest,
            )
            const onDisk = yield* folderDigestOf(
              fs,
              path,
              join(home, "authored", "scripts", script.name),
            )
            assert.strictEqual(onDisk, script.digest, script.name)
          }
          // Mine alone, as the plugin keeps it.
          const mode = statSync(join(home, "data", "scripts", APPROVALS_FILE)).mode & 0o777
          assert.strictEqual(mode, 0o600)
          // Everything they name, this project's plugins bring.
          yield* offered(REVIEW_AND_TELL.name)
          yield* offered(SUMMARIZE.name)
          yield* offered(LIST_TARGETS.name)
          yield* offered(READY_FOR_REVIEW.name)
        }),
      ),
  )

  it.live(
    "plays « Summarize » on a merge request: it reads it from the fake GitLab, then asks Claude, whose answer is its output",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const done = yield* ended(yield* launch(SUMMARIZE.name, mergeRequestRead))
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          assert.deepStrictEqual(done.launchedBy, { _tag: "Me" })
          assert.deepStrictEqual(done.outputs, { summary: SUMMARY })
          // The function gave it what colleagues wrote: the run, and so its question, are marked.
          assert.isTrue(done.readOutside)
          // The question was one session of the run, which answered and is gone.
          assert.strictEqual(done.sessions.length, 1)
          const sessions = yield* until(core.WatchSessions(), () => true)
          assert.isFalse(sessions.some((one) => one.id === done.sessions[0]))
          assert.include(yield* logOf(done.id), SUMMARY)
        }),
      ),
  )

  it.live(
    "plays « Summarize » with every place of a session taken: its question never waits for one",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const settings = yield* until(core.WatchPreferences(), () => true)
          yield* core.SetPreferences({ patch: { sessions: { ...settings.sessions, atOnce: 1 } } })
          const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
          const sessionWhen = (id: string, when: (session: Session) => boolean) =>
            Effect.map(
              until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
                all.some((one) => one.id === id && when(one)),
              ),
              (all) => all.find((one) => one.id === id) as Session,
            )
          // A session of mine works until it is stopped: the one place is taken.
          const working = yield* core.CreateSession({ workspace: workspace?.id ?? "" })
          yield* core.SendToSession({ id: working.id, text: "hang" })
          yield* sessionWhen(working.id, (it) => it.status === "running")
          // A message of mine to another waits for a place.
          const mine = yield* core.CreateSession({ workspace: workspace?.id ?? "" })
          yield* core.SendToSession({ id: mine.id, text: "in my turn" })
          yield* sessionWhen(mine.id, (it) => (it.awaitsPlace ?? null) !== null)

          // The script asks over its socket (`ask`), and its run's body sends the question: it
          // goes at once, past the places.
          const done = yield* ended(yield* launch(SUMMARIZE.name, mergeRequestRead))
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          assert.deepStrictEqual(done.outputs, { summary: SUMMARY })
          // No place was freed meanwhile: mine still waits.
          const still = yield* sessionWhen(mine.id, () => true)
          assert.isNotNull(still.awaitsPlace ?? null)
          assert.strictEqual((yield* sessionWhen(working.id, () => true)).status, "running")
          yield* core.InterruptSession({ id: working.id })
        }),
      ),
  )

  it.live(
    "runs « List the kinds of targets » on a workspace, with no Claude, and gives the kinds",
    () =>
      onReady(
        Effect.gen(function* () {
          yield* mergeRequestRead
          const done = yield* ended(yield* launch(LIST_TARGETS.name, workspaceRead))
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          assert.deepStrictEqual(done.sessions, [])
          const kinds = String(done.outputs.kinds).split(", ")
          assert.includeMembers(kinds, [WORKSPACE_KIND, MERGE_REQUEST.kind])
        }),
      ),
  )

  it.live(
    "starts a rule's run of « Summarize » alone on a fresh home's first start: the seed's approval is seen, no card asks",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          const { home } = yield* sandbox.ListSandboxInfo()
          yield* mergeRequestRead
          yield* offered(SUMMARIZE.name)
          // Nothing of mine has written the approvals since the seed: they are the seed's.
          const seeded = approvalsOn(home)
          const rule = yield* core.SaveRule({
            rule: {
              id: "summarize-failed-pipelines",
              name: "Summarize when a pipeline fails",
              enabled: true,
              on: ["gitlab.merge_request.pipelineFailed"],
              where: {},
              subject: { kind: "script", name: SUMMARIZE.name },
              inputs: {},
            },
            alone: null,
          })
          // I let it start alone, on what the Automations page shows of it.
          const shown = yield* until(core.WatchAutomations(), (it: AutomationsView) =>
            it.rules.some((one) => one.id === rule.id && one.sight !== null),
          )
          const sight = shown.rules.find((one) => one.id === rule.id)?.sight
          if (sight == null) return yield* Effect.die(new Error("no sight"))
          yield* core.AllowAlone({ owner: rule.owner, rule: rule.id, seen: seenOf(sight) })
          yield* sandbox.Happen({ cue: "pipeline-fails" })
          const isOurs = (one: Firing) => one.owner === CORE_SOURCE && one.rule === rule.id
          const view = yield* until(core.WatchAutomations(), (it: AutomationsView) =>
            it.firings.some((one) => isOurs(one) && one.status !== "launching"),
          )
          const firing = view.firings.find(isOurs)
          assert.strictEqual(firing?.status, "launched", JSON.stringify(firing))
          assert.deepStrictEqual(firing?.target, MERGE_REQUEST)
          // It ends on its own: never a wait on the card of a script nobody approved.
          const done = yield* ended(firing?.run ?? "")
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          assert.strictEqual(done.launchedBy._tag, "Rule")
          assert.deepStrictEqual(done.waits, [])
          assert.deepStrictEqual(done.outputs, { summary: SUMMARY })
          // A rule's start approves nothing: the file is as the seed wrote it.
          assert.deepStrictEqual(approvalsOn(home), seeded)
        }),
      ),
  )

  it.live("keeps the seed's other approvals when the plugin writes its first approval", () =>
    onReady(
      Effect.gen(function* () {
        const scripts = yield* pluginClient(ScriptsPlugin)
        const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
        yield* offered(SUMMARIZE.name)
        const seeded = approvalsOn(home)
        assert.deepStrictEqual(Object.keys(seeded.scripts).toSorted(), [
          "list-targets",
          "ready-for-review",
          "review-and-tell",
          "summarize",
        ])
        // I save a new script in Daive's editor: the first approval the plugin itself writes.
        const file: ScriptFile = {
          version: 1,
          description: "A script I just wrote.",
          inputs: [],
          outputs: [],
          bindings: [],
          effects: "read",
        }
        const saved = yield* scripts.SaveScript({
          previous: null,
          name: "mine",
          file,
          code: "export default async function () {\n  return {}\n}\n",
          base: null,
          force: false,
        })
        yield* offered("mine")
        const after = approvalsOn(home)
        assert.strictEqual(after.scripts.mine?.digest, saved.digest)
        for (const script of seededScripts()) {
          assert.deepStrictEqual(
            after.scripts[script.name],
            seeded.scripts[script.name],
            script.name,
          )
        }
        assert.strictEqual(Object.keys(after.scripts).length, 5)
      }),
    ),
  )

  it.live(
    "writes « Count my open merge requests » with Claude in a draft, which I test, then save",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const scripts = yield* pluginClient(ScriptsPlugin)
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          yield* mergeRequestRead
          const { id } = yield* scripts.CreateScriptDraft({
            id: newDraftId(Date.now(), Math.random()),
            file: {
              version: 1,
              description: "",
              inputs: [],
              outputs: [],
              bindings: [],
              effects: "read",
            },
            code: "",
            from: null,
            origin: "claude",
          })
          const { session } = yield* scripts.OpenScriptAuthor({
            script: null,
            draft: id,
            title: "Claude",
          })
          yield* core.SendToSession({ id: session, text: "Count my open merge requests." })
          const entries = yield* core.WatchSession({ id: session }).pipe(
            Stream.takeUntil((entry: SessionEntry) => entry.event._tag === "TurnFinished"),
            Stream.runCollect,
            Effect.timeout("30 seconds"),
          )
          // Its last check finds nothing: this project gives daive:gitlab.
          const checks = [...entries].flatMap(({ event }) =>
            event._tag === "ToolResult" && event.text.includes('"notChecked"')
              ? [JSON.parse(event.text) as { readonly problems: ReadonlyArray<unknown> }]
              : [],
          )
          assert.deepStrictEqual(
            checks.map((one) => one.problems.length),
            [1, 0],
          )
          const drafted = yield* until(
            scripts.WatchScriptDraft({ id }),
            (state: ScriptDraftState) => state._tag === "Draft" && state.code === COUNT_OPEN.code,
          )
          assert.deepStrictEqual(drafted._tag === "Draft" ? drafted.issues : null, [])

          // I test it as the editor shows it: a run of its own, on nothing.
          const { subject } = yield* scripts.TestScript({
            script: null,
            draft: id,
            file: COUNT_OPEN.file,
            code: COUNT_OPEN.code,
          })
          const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
            it.unlisted.some((one) => subjectKey(one.subject) === subjectKey(subject)),
          )
          const launchable = snapshot.unlisted.find(
            (one) => subjectKey(one.subject) === subjectKey(subject),
          )
          if (launchable === undefined) return yield* Effect.die("no test")
          const planned = plan({
            launchable,
            targets: [],
            kinds: snapshot.targetKinds,
            workspaces: yield* until(core.WatchWorkspaces(), (all) => all.length > 0),
            reads: {},
            choices: NO_CHOICES,
          })
          if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
          const tested = yield* ended((yield* core.Launch({ request: planned.request })).run.id)
          assert.strictEqual(tested.status, "succeeded", JSON.stringify(tested.error))
          assert.isAbove(Number(tested.outputs.count), 0)

          // Saved, it is a script of mine, approved as saved.
          const saved = yield* scripts.SaveScriptDraft({
            id,
            name: COUNT_OPEN.name,
            file: COUNT_OPEN.file,
            code: COUNT_OPEN.code,
            digest: drafted._tag === "Draft" ? drafted.digest : "",
          })
          yield* offered(COUNT_OPEN.name)
          assert.strictEqual(approvalsOn(home).scripts[COUNT_OPEN.name]?.digest, saved.digest)
        }),
      ),
  )
})

describe("« Ready for review », the scripts' milestone in the team's sandbox", () => {
  /** What it says of `team/api!42`: the others of `team/api` that wait for a review, synced. */
  const COMMENT =
    "Ready for review. Also waiting on this project, among those I follow: team/api!35, team/api!38, team/api!40, team/api!41, team/api!43."

  /** The two writes it declares, as the fake GitLab took them, the latest first. */
  const DECLARED: ReadonlyArray<readonly [string, unknown]> = [
    ["merge_request.note", { body: COMMENT }],
    ["merge_request.update", { add_labels: "RFR" }],
  ]

  /** The lines its run's log keeps of them: one per write, never what it sent. */
  const approvedLines = [
    "[daive] write gitlab.add_labels on team/api!42: approved beforehand",
    "[daive] write gitlab.post_comment on team/api!42: approved beforehand",
  ]

  it.live(
    "reads the store, labels the merge request and comments without a card, as I approved it",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          yield* mergeRequestRead
          const done = yield* ended(yield* launch(READY_FOR_REVIEW.name, mergeRequestRead))
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          assert.deepStrictEqual(done.waits, [])
          assert.deepStrictEqual(done.outputs, { waiting: 5 })
          // Read in the store: what others wrote marks the run, and takes none of its writes.
          assert.isTrue(done.readOutside)
          assert.deepStrictEqual(yield* gitlabWrites, DECLARED)
          assert.deepStrictEqual(yield* daiveLinesOf(done.id), approvedLines)
          // The fake GitLab holds the label: the plugin read it again.
          yield* until(core.WatchTargets({ refs: [MERGE_REQUEST] }), (all) =>
            all.some(
              (one) =>
                one._tag === "Found" &&
                (one.snapshot.values.labels as ReadonlyArray<string>).includes("RFR"),
            ),
          )
        }),
      ),
  )

  it.live(
    "asks before the write it does not declare, and my no stops it before anything leaves",
    () =>
      onReady(
        Effect.gen(function* () {
          yield* mergeRequestRead
          const id = yield* launch(READY_FOR_REVIEW.name, mergeRequestRead, { reviewer: "alice" })
          const card = yield* cardOf(id)
          assert.strictEqual(card.preview.operation, "gitlab.add_reviewers")
          assert.strictEqual(card.preview.target?.label, "team/api!42")
          assert.deepStrictEqual(yield* gitlabWrites, [])
          yield* answer(id, card, false)
          const done = yield* ended(id)
          assert.strictEqual(done.status, "failed")
          assert.include(JSON.stringify(done.error), "I said no to gitlab.add_reviewers")
          assert.deepStrictEqual(yield* gitlabWrites, [])
          assert.deepStrictEqual(yield* daiveLinesOf(id), [])
        }),
      ),
  )

  it.live(
    "starts alone from a plugin's trigger as approved; changed on disk, it waits for my yes",
    () =>
      onReady(
        Effect.gen(function* () {
          const probe = yield* pluginClient(Probe)
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          yield* mergeRequestRead
          yield* offered(READY_FOR_REVIEW.name)
          const trigger = probe.Trigger({ script: READY_FOR_REVIEW.name, target: MERGE_REQUEST })

          const alone = yield* ended(yield* trigger)
          assert.strictEqual(alone.status, "succeeded", JSON.stringify(alone.error))
          assert.deepStrictEqual(alone.launchedBy, { _tag: "Trigger", trigger: "probe/alone" })
          assert.deepStrictEqual(alone.waits, [])
          assert.deepStrictEqual(yield* daiveLinesOf(alone.id), approvedLines)
          assert.lengthOf(yield* gitlabWrites, 2)

          // Changed on disk since (a pull): nothing starts before my yes.
          const program = join(home, "authored", "scripts", READY_FOR_REVIEW.name, "script.ts")
          writeFileSync(program, `${READY_FOR_REVIEW.code}// Changed by a pull.\n`)
          const id = yield* trigger
          const card = yield* cardOf(id)
          assert.strictEqual(card.preview.operation, "scripts.start")
          assert.deepStrictEqual(
            card.preview.facts.map((fact) => fact.value),
            ["probe/alone", "script.ts", "gitlab.add_labels", "gitlab.post_comment"],
          )
          assert.lengthOf(yield* gitlabWrites, 2)
          yield* answer(id, card, true)
          const allowed = yield* ended(id)
          assert.strictEqual(allowed.status, "succeeded", JSON.stringify(allowed.error))
          assert.lengthOf(yield* gitlabWrites, 4)
        }),
        WITH_PROBE,
      ),
  )

  it.live("with writes off on GitLab, is refused its declared writes too: nothing leaves", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        yield* mergeRequestRead
        yield* core.SetPluginSettings({ plugin: "gitlab", values: { allowWrites: false } })
        const done = yield* ended(yield* launch(READY_FOR_REVIEW.name, mergeRequestRead))
        assert.strictEqual(done.status, "failed")
        assert.deepStrictEqual(done.waits, [])
        assert.include(JSON.stringify(done.error), "turned writes off")
        assert.deepStrictEqual(yield* gitlabWrites, [])
        // Its line was kept before it was sent; the next says it failed: none reads as made.
        assert.deepStrictEqual(yield* daiveLinesOf(done.id), [
          "[daive] write gitlab.add_labels on team/api!42: approved beforehand",
          "[daive] write gitlab.add_labels on team/api!42: failed",
        ])
      }),
    ),
  )
})

describe("my actions, as Claude finds them in a session I opened", () => {
  it.live("lists the scripts", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
        // The catalog has the seeded scripts before Claude looks.
        yield* until(core.WatchCatalog(), (catalog: CatalogSnapshot) =>
          catalog.launchables.some((one) => one.subject.name === READY_FOR_REVIEW.name),
        )
        const session = yield* core.CreateSession({ workspace: workspace?.id ?? "" })
        yield* core.SendToSession({ id: session.id, text: "/conversation find-actions" })
        const entries = yield* core.WatchSession({ id: session.id }).pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
          Stream.runCollect,
        )
        const answer = [...entries].flatMap(({ event }) =>
          event._tag === "ToolResult" ? [event] : [],
        )[0]
        assert.isDefined(answer)
        assert.isFalse(answer?.isError, answer?.text)
        const found = JSON.parse(answer?.text ?? "{}") as {
          readonly actions: ReadonlyArray<{ readonly action: string }>
        }
        assert.includeMembers(
          found.actions.map((one) => one.action),
          [`script:${REVIEW_AND_TELL.name}`, `script:${READY_FOR_REVIEW.name}`],
        )
      }),
    ),
  )

  it.live(
    "launches what Claude drafts once I say yes, as Claude's launch, the folder as I approved it",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
          yield* offered(REVIEW_AND_TELL.name)
          yield* mergeRequestRead
          const approvedBefore = JSON.stringify(
            approvalsOn((yield* (yield* sandboxClient).ListSandboxInfo()).home),
          )
          const session = yield* core.CreateSession({ workspace: workspace?.id ?? "" })
          yield* core.SendToSession({ id: session.id, text: "/conversation delegate" })
          const card = yield* launchCardOf(session.id)
          assert.strictEqual(card.launch?.subject.name, REVIEW_AND_TELL.name)
          // As I approved it: the card has nothing to warn of.
          assert.isUndefined(card.launch?.unapproved)
          assert.deepStrictEqual(
            card.launch?.asked.targets.map((one) => one.label),
            ["team/api!42"],
          )
          const { runs } = yield* core.AnswerLaunch({
            session: session.id,
            card: card.id,
            answer: {
              _tag: "Launch",
              requests: card.launch?.planned.map((one) => one.request) ?? [],
            },
          })
          assert.lengthOf(runs, 1)
          const [run] = runs
          assert.deepStrictEqual(run?.launchedBy, {
            _tag: "Session",
            session: session.id,
            toolUse: card.id,
            by: "claude",
          })
          // Claude's call answered: the turn goes on, and the run runs apart.
          const answer = yield* toolAnswerOf(session.id, "core_launch")
          assert.isFalse(answer.isError, answer.text)
          const read = JSON.parse(answer.text) as { readonly runs: ReadonlyArray<{ run: string }> }
          assert.strictEqual(read.runs[0]?.run, run?.id)
          // My yes on Claude's card approves no folder.
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          assert.strictEqual(JSON.stringify(approvalsOn(home)), approvedBefore)
          // The approved folder started at once, with no card of its own: it went as far as the
          // agent it launches as a step, whose review waits for me.
          const started = yield* until(core.WatchRun({ id: run?.id ?? "" }), (it: Run) =>
            it.waits.some((wait) => wait._tag === "Child"),
          )
          assert.isFalse(started.waits.some((wait) => wait._tag === "Confirm"))
        }),
      ),
  )

  it.live(
    "runs a folder changed since I approved it on my yes to Claude's card, approving nothing: each write asks",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
          yield* offered(READY_FOR_REVIEW.name)
          yield* mergeRequestRead
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          // Changed on disk since I approved it (the session rewrote it, a pull).
          const program = join(home, "authored", "scripts", READY_FOR_REVIEW.name, "script.ts")
          writeFileSync(program, `${READY_FOR_REVIEW.code}// Changed by Claude.\n`)
          yield* changedSeen(READY_FOR_REVIEW.name)
          const approvedBefore = JSON.stringify(approvalsOn(home))
          const session = yield* core.CreateSession({ workspace: workspace?.id ?? "" })
          yield* core.SendToSession({
            id: session.id,
            text: `call core_launch ${JSON.stringify({
              action: `script:${READY_FOR_REVIEW.name}`,
              targets: ["team/api!42"],
              why: "Put it up for review.",
              wait: 0,
            })}`,
          })
          const card = yield* launchCardOf(session.id)
          // The card says it: it runs, and each write asks me.
          assert.isTrue(card.launch?.unapproved)
          const { runs } = yield* core.AnswerLaunch({
            session: session.id,
            card: card.id,
            answer: {
              _tag: "Launch",
              requests: card.launch?.planned.map((one) => one.request) ?? [],
            },
          })
          const id = runs[0]?.id ?? ""
          // No card to start it: my yes to Claude's card started it. Its declared write asks.
          const asked = yield* cardOf(id)
          assert.strictEqual(asked.preview.operation, "gitlab.add_labels")
          assert.deepStrictEqual(yield* gitlabWrites, [])
          assert.strictEqual(JSON.stringify(approvalsOn(home)), approvedBefore)
          yield* answer(id, asked, false)
          const done = yield* ended(id)
          assert.strictEqual(done.status, "failed")
          assert.deepStrictEqual(yield* gitlabWrites, [])
          assert.strictEqual(JSON.stringify(approvalsOn(home)), approvedBefore)
        }),
      ),
  )

  it.live("launches three summaries on one card, and a quick end answers in the call", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
        yield* offered(SUMMARIZE.name)
        yield* mergeRequestRead
        const session = yield* core.CreateSession({ workspace: workspace?.id ?? "" })
        yield* core.SendToSession({ id: session.id, text: "/conversation delegate-many" })
        const card = yield* launchCardOf(session.id)
        assert.lengthOf(card.launch?.planned ?? [], 3)
        const { runs } = yield* core.AnswerLaunch({
          session: session.id,
          card: card.id,
          answer: {
            _tag: "Launch",
            requests: card.launch?.planned.map((one) => one.request) ?? [],
          },
        })
        assert.lengthOf(runs, 3)
        const answer = yield* toolAnswerOf(session.id, "core_launch")
        assert.isFalse(answer.isError, answer.text)
        const read = JSON.parse(answer.text) as {
          readonly runs: ReadonlyArray<{ readonly status: string; readonly outputs?: unknown }>
        }
        assert.deepStrictEqual(
          read.runs.map((one) => one.status),
          ["succeeded", "succeeded", "succeeded"],
        )
      }),
    ),
  )
})

/** The launch card the session `id` shows, once it shows one. */
const launchCardOf = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const session = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.some((it) => it.launch !== undefined)),
    )
    const card = session.find((one) => one.id === id)?.pending.find((it) => it.launch !== undefined)
    return card === undefined ? yield* Effect.die("no launch card") : card
  })

/** The answer of the first call of `tool` in the session `id`, once it came. */
const toolAnswerOf = (id: string, tool: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const entries: ReadonlyArray<SessionEntry> = yield* until(
      core.WatchSession({ id }).pipe(
        Stream.scan(
          (): ReadonlyArray<SessionEntry> => [],
          (all, one) => [...all, one],
        ),
      ),
      (all: ReadonlyArray<SessionEntry>) => resultOf(all, tool) !== undefined,
    )
    const result = resultOf(entries, tool)
    return result === undefined ? yield* Effect.die("no answer") : result
  })

/** The result of the first call of `tool` among `entries`. */
const resultOf = (entries: ReadonlyArray<SessionEntry>, tool: string) => {
  const call = entries.find(
    ({ event }) => event._tag === "ToolUse" && event.tool === `mcp__daive__${tool}`,
  )
  if (call === undefined || call.event._tag !== "ToolUse") return undefined
  const id = call.event.id
  for (const { event } of entries) {
    if (event._tag === "ToolResult" && event.id === id) return event
  }
  return undefined
}
