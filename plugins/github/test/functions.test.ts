import { fileURLToPath } from "node:url"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  saveSecret,
  TestApp,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  type ConfirmWait,
  isEnded,
  ME_GRANT,
  type OperationPreview,
  plan,
  type Run,
  subjectKey,
  type TargetLookup,
  type Text,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { checksFail, commitsPushed } from "../src/sandbox/cues.ts"
import { FAKE_TOKEN } from "../src/sandbox/world.ts"
import { APART } from "../src/server/domain/inert.ts"
import { GitHubPlugin } from "../src/shared/plugin.ts"
import { type FakeGitHub, fakeGitHub } from "./fixtures.ts"

/**
 * The operations and the functions of the two kinds, called by the action of a test plugin as the
 * code I write calls them, and by a scripted session, against the fake GitHub. Never the real one.
 */

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
const CALLER = fileURLToPath(new URL("./fixtures/caller", import.meta.url))

const PULL = "github.pull_request"
const ISSUE = "github.issue"
const PR_42 = "PR_acme-api_42"
const PR_36 = "PR_acme-api_36"
const PR_43 = "PR_acme-api_43"
const ISSUE_47 = "I_acme-api_47"

interface Caller {
  readonly core: Effect.Success<typeof coreClient>
  readonly fake: FakeGitHub
  readonly workspace: string
}

/** What the caller's run says came back: the outputs, or why not. */
interface Result {
  readonly outputs?: Readonly<Record<string, unknown>>
  readonly preview?: OperationPreview | null
  readonly failed?: { readonly message: Text; readonly reason: string; readonly partial?: unknown }
  readonly cancelled?: boolean
}

/** Connects the plugin to the fake, writes allowed or not, and waits until its targets are read. */
const connect = (url: string, allowWrites: boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "github", values: { url, allowWrites } })
    yield* saveSecret({ owner: "github", name: "token", value: FAKE_TOKEN })
    const github = yield* pluginClient(GitHubPlugin)
    yield* until(github.WatchIssues(), (one) => one._tag === "Ready" && one.items.length > 0)
    yield* until(
      core.WatchTargets({
        refs: [
          { kind: PULL, id: PR_42 },
          { kind: ISSUE, id: ISSUE_47 },
        ],
      }),
      (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
    )
  })

const withCaller = <A, E, R>(allowWrites: boolean, test: (ctx: Caller) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "H-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home/api`, { recursive: true })
    return yield* Effect.gen(function* () {
      const fake = yield* fakeGitHub
      yield* connect(fake.url, allowWrites)
      const core = yield* coreClient
      const { id } = yield* core.AddWorkspace({ path: "~/api" })
      yield* until(core.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
        all.some((one) => one.id === id),
      )
      return yield* test({ core, fake, workspace: id })
    }).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN, CALLER] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Launches the caller: it calls `github.<name>` on `target`. Gives its run. */
const launch = (
  { core, workspace }: Caller,
  definition: "asked" | "approved",
  name: string,
  inputs: Readonly<Record<string, unknown>>,
  target: string,
) =>
  Effect.gen(function* () {
    const subject = `caller:${definition}`
    const snapshot = yield* until(core.WatchCatalog(), (all: CatalogSnapshot) =>
      all.launchables.some((one) => subjectKey(one.subject) === subject),
    )
    const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === subject)
    if (launchable === undefined) return yield* Effect.die("no caller")
    const found = yield* core.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace }] })
    const planned = plan({
      launchable,
      targets: found.flatMap((one: TargetLookup) => (one._tag === "Found" ? [one.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* until(core.WatchWorkspaces(), () => true),
      reads: {},
      choices: {
        inputs: { function: `github.${name}`, target, inputs: JSON.stringify(inputs) },
        workspace: null,
      },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* core.Launch({ request: planned.request })
    return run.id
  })

const confirmOf = (run: Run): ConfirmWait | undefined =>
  run.waits.find((wait): wait is ConfirmWait => wait._tag === "Confirm")

/** What came back to the run `id`, once it ended. */
const resultOf = ({ core }: Caller, id: string) =>
  Effect.map(
    until(core.WatchRun({ id }), (run: Run) => isEnded(run.status)),
    (run): Result => {
      assert.strictEqual(run.status, "succeeded", JSON.stringify(run.error))
      return JSON.parse(String(run.outputs.result)) as Result
    },
  )

/** `github.<name>` called on `target` by an action whose writes I approved beforehand. */
const call = (
  ctx: Caller,
  name: string,
  inputs: Readonly<Record<string, unknown>> = {},
  target = PR_42,
) => Effect.flatMap(launch(ctx, "approved", name, inputs, target), (id) => resultOf(ctx, id))

const failedWith = (result: Result) => textKeyOf(result.failed?.message)

/** What the fake took: each write's kind, what it is on, and what was sent. */
const taken = ({ fake }: Caller) => fake.writes.map((one) => [one.kind, one.entity?.id, one.body])

/** A request that changes something: neither a read, nor a query of GraphQL. */
const wroteTo = ({ fake }: Caller) =>
  fake.requests.filter((one) => one.method !== "GET" && !one.url.endsWith("/graphql"))

const READS = ["get_checks", "get_issue", "get_pull_request", "list_threads"]
const PULL_WRITES = [
  "add_assignees",
  "add_labels",
  "add_reviewers",
  "approve",
  "draft_review",
  "post_comment",
  "post_review",
  "remove_labels",
  "reply_to_thread",
  "rerun_failed_jobs",
  "resolve_thread",
  "update_description",
]
const ISSUE_WRITES = [
  "add_issue_assignees",
  "add_issue_labels",
  "post_issue_comment",
  "remove_issue_labels",
  "update_issue_description",
]

describe("the functions of a pull request and of an issue", () => {
  it.live("are listed: each write asks, no read does, and none closes an issue", () =>
    withCaller(false, (ctx) =>
      Effect.gen(function* () {
        const snapshot = yield* until(ctx.core.WatchCatalog(), (all: CatalogSnapshot) =>
          all.functions.some((one) => one.id === "github.approve"),
        )
        const mine = snapshot.functions.filter((one) => one.plugin === "github")
        assert.deepStrictEqual(
          mine.map((one) => one.id.replace("github.", "")).sort(),
          [...READS, ...PULL_WRITES, ...ISSUE_WRITES].sort(),
        )
        for (const one of mine) {
          const name = one.id.replace("github.", "")
          const write = !READS.includes(name)
          assert.strictEqual(one.effect, write ? "write" : "read", name)
          assert.strictEqual(one.confirm, write, name)
          const onIssue = name === "get_issue" || ISSUE_WRITES.includes(name)
          assert.strictEqual(one.kind, onIssue ? ISSUE : PULL, name)
          assert.isAbove(one.description.length, 40, name)
        }
        assert.deepStrictEqual(
          snapshot.operations
            .filter((one) => one.plugin === "github")
            .map((one) => [one.id, one.kind, one.effect, one.confirm])
            .sort(),
          [
            ["github.post_comment", PULL, "write", true],
            ["github.post_issue_comment", ISSUE, "write", true],
            ["github.post_review", PULL, "write", true],
            ["github.read_issue", ISSUE, "read", false],
            ["github.read_pull_request", PULL, "read", false],
          ],
        )
      }),
    ),
  )

  it.live("read what GitHub says, and write nothing", () =>
    withCaller(false, (ctx) =>
      Effect.gen(function* () {
        assert.deepInclude((yield* call(ctx, "get_pull_request")).outputs, {
          title: "Fix login redirect",
          state: "open",
          draft: false,
          source_branch: "fix-login-redirect",
          target_branch: "main",
          reference: "acme/api#42",
          checks: "running",
          closes: ["acme/api#41"],
        })
        const threads = yield* call(ctx, "list_threads", { unresolved: true }, PR_36)
        assert.lengthOf(threads.outputs?.threads as ReadonlyArray<unknown>, 2)
        assert.isFalse(threads.outputs?.cut)
        yield* ctx.fake.change((world, now) => checksFail(world, now))
        const checks = yield* call(ctx, "get_checks", { fresh: true })
        assert.strictEqual(checks.outputs?.status, "failed")
        assert.deepInclude((yield* call(ctx, "get_issue", {}, "I_acme-api_44")).outputs, {
          title: "Exporting the orders of a year times out",
          state: "open",
          type: "Bug",
          parent: "acme/api#31",
          blocked_by: ["acme/api#46"],
        })
        assert.deepStrictEqual(taken(ctx), [])
        assert.deepStrictEqual(wroteTo(ctx), [])
      }),
    ),
  )

  it.live(
    "refuse every write while writes are off: before any card, and approved",
    () =>
      withCaller(false, (ctx) =>
        Effect.gen(function* () {
          const asked = yield* launch(ctx, "asked", "add_labels", { labels: ["docs"] }, PR_42)
          const run = yield* until(
            ctx.core.WatchRun({ id: asked }),
            (one: Run) => confirmOf(one) !== undefined || isEnded(one.status),
          )
          assert.isUndefined(confirmOf(run))
          const inputs: Readonly<Record<string, unknown>> = {
            labels: ["docs"],
            reviewers: ["alice"],
            assignees: ["alice"],
            body: "Ok.",
            summary: "Ok.",
            description: "New.",
            thread: "PRRT_1",
          }
          const { functions } = yield* until(ctx.core.WatchCatalog(), () => true)
          for (const name of [...PULL_WRITES, ...ISSUE_WRITES]) {
            const declared = functions.find((one) => one.id === `github.${name}`)?.inputs ?? []
            const given = Object.fromEntries(
              declared.flatMap((one) =>
                one.name in inputs ? [[one.name, inputs[one.name]] as const] : [],
              ),
            )
            const target = ISSUE_WRITES.includes(name) ? ISSUE_47 : PR_42
            assert.strictEqual(
              failedWith(yield* call(ctx, name, given, target)),
              "github.write.off",
              name,
            )
          }
          assert.deepStrictEqual(taken(ctx), [])
          assert.deepStrictEqual(wroteTo(ctx), [])
        }),
      ),
    30_000,
  )

  it.live("ask with exactly what leaves: denied nothing leaves, allowed it leaves once", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const body = "Fixes #41, cc @alice\n/deploy"
        const inert = `Fixes${APART} #41, cc @${APART}alice\n\\/deploy`
        for (const allow of [false, true]) {
          const id = yield* launch(ctx, "asked", "post_comment", { body }, PR_42)
          const run = yield* until(
            ctx.core.WatchRun({ id }),
            (one: Run) => confirmOf(one) !== undefined || isEnded(one.status),
          )
          const card = confirmOf(run)
          if (card === undefined) return yield* Effect.die("no card")
          assert.strictEqual(card.preview.operation, "github.post_comment")
          assert.strictEqual(card.preview.text, inert)
          yield* ctx.core.AnswerWait({
            run: id,
            wait: card.id,
            answer: { _tag: "Confirm", allow },
          })
          const result = yield* resultOf(ctx, id)
          assert.strictEqual(result.cancelled ?? false, !allow)
          assert.deepStrictEqual(
            taken(ctx),
            allow ? [["pull_request.comment", PR_42, { body: inert }]] : [],
          )
        }
      }),
    ),
  )

  it.live("post one review with all its comments, on lines of the diff alone", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const comments = [
          { body: "Check this.", file: "src/cache.js", line: 2 },
          { body: "Name it.", file: "src/cache.js", line: 3 },
          { body: "Why?", file: "src/index.js", line: 1 },
        ]
        const posted = yield* call(ctx, "post_review", { summary: "Two things.", comments }, PR_43)
        assert.strictEqual(posted.outputs?.comments, 3, JSON.stringify(posted))
        assert.lengthOf(ctx.fake.writes, 1)
        assert.deepInclude(ctx.fake.writes[0]?.body as object, {
          event: "COMMENT",
          body: "Two things.",
          comments: comments.map(({ body, file, line }) => ({
            path: file,
            line,
            side: "RIGHT",
            body,
          })),
        })
        // A line the diff does not show, and a verdict on my own: refused before anything leaves.
        const outside = [{ body: "Here.", file: "src/cache.js", line: 900 }]
        assert.strictEqual(
          failedWith(yield* call(ctx, "post_review", { comments: outside }, PR_43)),
          "github.review.outsideDiff",
        )
        assert.strictEqual(
          failedWith(
            yield* call(ctx, "post_review", { summary: "No.", verdict: "request_changes" }, PR_42),
          ),
          "github.review.ownPullRequest",
        )
        assert.lengthOf(ctx.fake.writes, 1)
        // A draft is kept for me; while it waits, no other review leaves.
        const draft = yield* call(ctx, "draft_review", { comments }, PR_43)
        assert.match(String(draft.outputs?.url), /#pullrequestreview-/)
        assert.notProperty(ctx.fake.writes[1]?.body as object, "event")
        assert.strictEqual(
          failedWith(yield* call(ctx, "post_review", { summary: "Again." }, PR_43)),
          "github.review.hasDraft",
        )
        assert.lengthOf(ctx.fake.writes, 2)
      }),
    ),
  )

  it.live("approve only the commit Daive read, and never my own", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        assert.strictEqual(failedWith(yield* call(ctx, "approve")), "github.review.ownPullRequest")
        assert.strictEqual(
          failedWith(yield* call(ctx, "approve", { sha: "0123456789" }, PR_43)),
          "github.approve.notRead",
        )
        yield* ctx.fake.change((world, now) =>
          commitsPushed(world, now, { reference: "acme/api#43", author: "alice" }),
        )
        assert.strictEqual(
          failedWith(yield* call(ctx, "approve", {}, PR_43)),
          "github.approve.moved",
        )
        assert.deepStrictEqual(taken(ctx), [])
      }),
    ),
  )

  it.live(
    "label, assign, ask for reviewers, reply, resolve, describe and rerun",
    () =>
      withCaller(true, (ctx) =>
        Effect.gen(function* () {
          const labels = yield* call(ctx, "add_labels", { labels: ["docs"] }, PR_36)
          assert.sameMembers(labels.outputs?.labels as Array<string>, ["backend", "docs"])
          const removed = yield* call(ctx, "remove_labels", { labels: ["docs", "bug"] }, PR_36)
          assert.deepStrictEqual(removed.outputs?.labels, ["backend"])
          assert.strictEqual(
            failedWith(yield* call(ctx, "add_labels", { labels: ["nope"] })),
            "github.labels.unknown",
          )
          const awaited = yield* call(ctx, "add_reviewers", { reviewers: ["@bob", "acme/backend"] })
          assert.sameMembers(awaited.outputs?.awaited as Array<string>, ["bob", "acme/backend"])
          assert.strictEqual(
            failedWith(yield* call(ctx, "add_reviewers", { reviewers: ["other/team"] })),
            "github.reviewers.otherOwner",
          )
          // GitHub leaves out in silence who it does not know: said.
          assert.strictEqual(
            failedWith(yield* call(ctx, "add_assignees", { assignees: ["bob", "zed"] })),
            "github.write.leftOut",
          )

          const { outputs } = yield* call(ctx, "list_threads", { unresolved: true }, PR_36)
          const [thread] = (outputs?.threads ?? []) as ReadonlyArray<{ readonly id: string }>
          const id = thread?.id ?? ""
          const replied = yield* call(ctx, "reply_to_thread", { thread: id, body: "Done." }, PR_36)
          assert.match(String(replied.outputs?.url), /#discussion_r/)
          const resolved = yield* call(ctx, "resolve_thread", { thread: id }, PR_36)
          assert.isTrue(resolved.outputs?.resolved)
          // A thread of another pull request is not one of this one.
          assert.isDefined((yield* call(ctx, "resolve_thread", { thread: id }, PR_42)).failed)

          const described = yield* call(ctx, "update_description", { description: "New." }, PR_36)
          assert.isTrue(described.outputs?.changed)
          assert.strictEqual(
            failedWith(yield* call(ctx, "rerun_failed_jobs", {}, PR_36)),
            "github.rerun.none",
          )
          const again = yield* call(ctx, "rerun_failed_jobs", {}, "PR_acme-api_39")
          assert.deepStrictEqual(again.outputs?.runs, [700_039])
          assert.deepStrictEqual(
            ctx.fake.writes.map((one) => one.kind),
            [
              "pull_request.labels",
              "pull_request.unlabel",
              "pull_request.reviewers",
              "pull_request.assignees",
              "pull_request.reply",
              "pull_request.resolve",
              "pull_request.description",
              "pull_request.rerun",
            ],
          )
        }),
      ),
    30_000,
  )

  it.live("write on an issue the same way, and lose nobody's edit", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const comment = yield* call(ctx, "post_issue_comment", { body: "On it." }, ISSUE_47)
        assert.match(String(comment.outputs?.url), /\/issues\/47#issuecomment-/)
        yield* call(ctx, "add_issue_labels", { labels: ["bug"] }, ISSUE_47)
        yield* call(ctx, "add_issue_assignees", { assignees: ["bob"] }, ISSUE_47)
        yield* call(ctx, "remove_issue_labels", { labels: ["bug"] }, ISSUE_47)
        assert.deepStrictEqual(taken(ctx), [
          ["issue.comment", ISSUE_47, { body: "On it." }],
          ["issue.labels", ISSUE_47, { labels: ["bug"] }],
          ["issue.assignees", ISSUE_47, { assignees: ["bob"] }],
          ["issue.unlabel", ISSUE_47, { label: "bug" }],
        ])
        yield* ctx.fake.change((world) => ({
          ...world,
          issues: world.issues.map((one) =>
            one.number === 47 ? { ...one, body: "Alice rewrote it." } : one,
          ),
        }))
        assert.strictEqual(
          failedWith(
            yield* call(ctx, "update_issue_description", { description: "Mine." }, ISSUE_47),
          ),
          "github.description.changed",
        )
        assert.lengthOf(ctx.fake.writes, 4)
      }),
    ),
  )
})

describe("the operations of a session", () => {
  it.live("read a pull request and an issue as Markdown, never the token", () =>
    withCaller(false, (ctx) =>
      Effect.gen(function* () {
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: PLUGIN })
        const said = (text: string, turns: number) =>
          Effect.gen(function* () {
            yield* ctx.core.SendToSession({ id, text })
            let finished = 0
            const entries = yield* ctx.core.WatchSession({ id }).pipe(
              Stream.takeUntil(
                ({ event }) => event._tag === "TurnFinished" && ++finished === turns,
              ),
              Stream.runCollect,
              Effect.timeout("20 seconds"),
            )
            return JSON.stringify([...entries])
          })
        const pull = yield* said('call github_read_pull_request {"target":"acme/api#36"}', 1)
        assert.include(pull, "Pull request acme/api#36")
        assert.include(pull, "can it ask the database for one page?")
        const issue = yield* said('call github_read_issue {"target":"acme/api#47"}', 2)
        assert.include(issue, "Issue acme/api#47")
        assert.include(issue, "The mobile app would use it too.")
        assert.notInclude(`${pull}${issue}`, FAKE_TOKEN)
        assert.deepStrictEqual(wroteTo(ctx), [])
      }),
    ),
  )
})
