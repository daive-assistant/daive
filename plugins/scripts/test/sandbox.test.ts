import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, sandboxClient } from "@daive/sandbox/testing"
import {
  type AutomationsView,
  type CatalogSnapshot,
  CORE_SOURCE,
  type Firing,
  isEnded,
  NO_CHOICES,
  plan,
  type Run,
  type SessionEntry,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Option, Path, Schema, Stream } from "effect"
import sandbox, {
  COUNT_OPEN,
  folderOf,
  LIST_TARGETS,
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
import { type ScriptDraftState, ScriptRpcs } from "../src/shared/rpcs.ts"
import type { ScriptFile, ScriptInfo } from "../src/shared/script.ts"

// The real app and real processes of Node: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

/** The team's project: the agents, GitLab and Scripts plugins, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("../../../examples/team", import.meta.url))

/** `team/api!42` of the GitLab sandbox's fake, as the catalog names it. */
const MERGE_REQUEST = { kind: "gitlab.merge_request", id: "1042" } as const

/** The first element of `stream` that `test` accepts, within 30 s. */
const until = <A, E, R>(stream: Stream.Stream<A, E, R>, test: (a: A) => boolean) =>
  stream.pipe(
    Stream.filter(test),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
    Effect.timeout("30 seconds"),
  )

/** The test `body` on the sandbox of the project, seeded `ready`, on a home of its own. */
const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })),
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

/** The workspace `api` the core's `ready` seed adds, as a target. */
const workspaceRead = Effect.gen(function* () {
  const core = yield* coreClient
  const [workspace] = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
  return yield* core.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace?.id ?? "" }] })
})

/**
 * Launches the script `name` on the targets `found` reads (`team/api!42`, or a workspace), as the
 * launch dialog does: its run's id.
 */
const launch = <E, R>(name: string, found: Effect.Effect<ReadonlyArray<TargetLookup>, E, R>) =>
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
      choices: NO_CHOICES,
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

/** The approvals file of the plugin, under `home`, as it is on disk now. */
const approvalsOn = (home: string) =>
  Schema.decodeUnknownSync(ApprovalsFile)(
    JSON.parse(readFileSync(join(home, "data", "scripts", APPROVALS_FILE), "utf8")),
  )

describe("the scripts plugin in the sandbox", () => {
  it("seeds three scripts with no problem, as Daive's editor saves them, and plays the question", () => {
    const scripts = seededScripts()
    assert.deepStrictEqual(
      scripts.map((one) => one.name),
      ["review-and-tell", "summarize", "list-targets"],
    )
    for (const script of scripts) {
      assert.deepStrictEqual(scriptFileIssues(script.name, script.file), [], script.name)
      const folder = folderOf(script)
      assert.strictEqual(folder["script.json"], scriptJsonOf(script.file), script.name)
      assert.strictEqual(folder["tsconfig.json"], scriptTsconfigOf(script.name), script.name)
      assert.strictEqual(folder["script.ts"], script.code, script.name)
    }
    // Two bind to a merge request: launched on one, or by a rule on one. The third is launched on
    // a workspace, and needs neither Claude nor GitLab.
    assert.deepStrictEqual(
      scripts.map((one) => one.file.bindings),
      [[{ kind: MERGE_REQUEST.kind }], [{ kind: MERGE_REQUEST.kind }], []],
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
          const scripts = yield* pluginClient("scripts", ScriptRpcs)
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          const listed = yield* until(
            scripts.WatchScripts(),
            (all: ReadonlyArray<ScriptInfo>) => all.length === 3,
          )
          assert.deepStrictEqual(
            listed.map((one) => [one.name, one.issues.length]),
            [
              ["list-targets", 0],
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
          // The question was one session of the run, which answered and is gone.
          assert.strictEqual(done.sessions.length, 1)
          const sessions = yield* until(core.WatchSessions(), () => true)
          assert.isFalse(sessions.some((one) => one.id === done.sessions[0]))
          const log = yield* core.WatchRunLog({ id: done.id, from: 0 }).pipe(
            Stream.runHead,
            Effect.timeoutOption("3 seconds"),
            Effect.map((chunk) => Option.getOrUndefined(Option.flatten(chunk))?.text ?? ""),
          )
          assert.include(log, SUMMARY)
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
              mode: "auto",
            },
          })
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
        const scripts = yield* pluginClient("scripts", ScriptRpcs)
        const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
        yield* offered(SUMMARIZE.name)
        const seeded = approvalsOn(home)
        assert.deepStrictEqual(Object.keys(seeded.scripts).toSorted(), [
          "list-targets",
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
        assert.strictEqual(Object.keys(after.scripts).length, 4)
      }),
    ),
  )

  it.live(
    "writes « Count my open merge requests » with Claude in a draft, which I test, then save",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const scripts = yield* pluginClient("scripts", ScriptRpcs)
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          yield* mergeRequestRead
          const { id } = yield* scripts.CreateScriptDraft({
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

          // I test it as the editor shows it: a run of its own, on a workspace.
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
            targets: (yield* workspaceRead).flatMap((one) =>
              one._tag === "Found" ? [one.snapshot] : [],
            ),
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
