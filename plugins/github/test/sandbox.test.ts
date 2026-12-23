import { existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  Allow,
  Deny,
  isTextKey,
  ME_GRANT,
  type Notification,
  type Session,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import type { GitHubState } from "../src/shared/index.ts"
import { GitHubPlugin } from "../src/shared/plugin.ts"
import { referenceOf } from "../src/shared/reference.ts"

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/github", import.meta.url))

const itemOf = (state: GitHubState, view: string, reference: string) =>
  state._tag === "Ready"
    ? state.views
        .find((one) => one.view.id === view)
        ?.items.find((item) => referenceOf(item.pullRequest) === reference)
    : undefined

const isAbout = (kind: string, reference: string) => (notice: Notification) =>
  notice.source === "github" &&
  notice.kind === kind &&
  isTextKey(notice.title) &&
  notice.title.params?.reference === reference

/** The plugin's notice of `kind` about `reference`, once there is one. */
const noticeOf = (kind: string, reference: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchNotifications(), (some) =>
      some.some(isAbout(kind, reference)),
    )
    return all.find(isAbout(kind, reference))
  })

const sandbox = <A, E, R>(seed: string, test: Effect.Effect<A, E, R>) =>
  test.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed })),
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** A pull request and an issue, found as targets. */
const found = (kind: string, id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const ref = { kind, id }
    const [one] = yield* until(
      core.WatchTargets({ refs: [ref] }),
      (all: ReadonlyArray<TargetLookup>) => all.every((it) => it._tag === "Found"),
    )
    if (one?._tag !== "Found") return yield* Effect.die("not found")
    return one.snapshot
  })

const PR_42 = "PR_acme-api_42"

// Each starts a whole sandbox: a busy machine takes its time.
describe("the sandbox of the GitHub plugin", { timeout: 60_000 }, () => {
  it.live(
    "connects `ready` to its fake GitHub, and each cue moves the fake's world, told by its notice",
    () =>
      sandbox(
        "ready",
        Effect.gen(function* () {
          const box = yield* sandboxClient
          const core = yield* coreClient
          const github = yield* pluginClient(GitHubPlugin)

          const info = yield* box.ListSandboxInfo()
          const remote = info.remotes.github
          assert.match(remote ?? "", /^http:\/\/127\.0\.0\.1:\d+$/)
          const tabs = yield* until(core.WatchPluginSettings(), (all) =>
            all.some((one) => one.plugin === "github"),
          )
          const values = tabs.find((one) => one.plugin === "github")?.values
          assert.strictEqual(values?.url, remote)
          assert.isTrue(values?.allowWrites)
          assert.notProperty(values ?? {}, "token")
          const check = yield* core.CheckPluginSettings({ plugin: "github" })
          assert.isTrue(check.ok)
          assert.include(
            check.facts.map((fact) => fact.value),
            "@camille",
          )
          assert.isTrue(existsSync(join(info.home, "fakes", "github", "world.json")))

          assert.deepStrictEqual(
            (yield* box.ListCues())
              .filter((cue) => cue.plugin === "github")
              .map((cue) => cue.name)
              .sort(),
            [
              "approved",
              "change",
              "changes-requested",
              "checks-fail",
              "checks-pass",
              "checks-run",
              "commits-pushed",
              "conflicts",
              "empty",
              "github-down",
              "github-up",
              "issue-assigned",
              "issue-closed",
              "limit-hit",
              "limit-near",
              "many",
              "merged",
              "optional-check-fails",
              "review-requested",
              "thread-replied",
              "threads-added",
            ],
          )

          const view = (test: (state: GitHubState) => boolean) =>
            until(github.WatchPullRequestViews(), test)
          const pr = "acme/api#42"
          yield* view((state) => itemOf(state, "mine", pr) !== undefined)
          yield* until(github.WatchIssues(), (one) => one._tag === "Ready" && one.items.length > 0)

          yield* box.Happen({ cue: "checks-fail" })
          const failed = yield* noticeOf("checksFailed", pr)
          assert.strictEqual(failed?.href, "/p/github/pr/acme/api/42")
          yield* view((state) => itemOf(state, "mine", pr)?.blocks[0] === "checksFailed")
          yield* box.Happen({ cue: "checks-run" })
          yield* view((state) => itemOf(state, "mine", pr)?.pullRequest.checks === "running")
          yield* box.Happen({ cue: "checks-fail" })
          yield* view((state) => itemOf(state, "mine", pr)?.blocks[0] === "checksFailed")
          yield* box.Happen({ cue: "checks-pass" })
          yield* noticeOf("checksPassed", pr)
          // It fails, and holds nothing back.
          yield* box.Happen({ cue: "optional-check-fails" })
          yield* view((state) => {
            const item = itemOf(state, "mine", pr)
            return item?.pullRequest.mergeState === "BLOCKED" && item.blocks.length === 0
          })
          yield* box.Happen({ cue: "approved" })
          yield* noticeOf("approved", pr)
          yield* noticeOf("ready", pr)
          yield* box.Happen({ cue: "threads-added" })
          yield* noticeOf("newThreads", pr)
          yield* box.Happen({ cue: "changes-requested" })
          yield* noticeOf("changesRequested", pr)
          yield* box.Happen({ cue: "conflicts" })
          yield* noticeOf("conflicts", pr)
          yield* box.Happen({ cue: "commits-pushed" })
          yield* noticeOf("commitsPushed", pr)
          yield* box.Happen({ cue: "thread-replied" })
          yield* noticeOf("threadReplied", "acme/api#36")
          yield* box.Happen({ cue: "review-requested" })
          yield* noticeOf("toReview", "acme/api#57")
          yield* view((state) => itemOf(state, "toReview", "acme/api#57")?.stage === "toReview")
          yield* box.Happen({ cue: "issue-assigned" })
          yield* noticeOf("issueAssigned", "acme/api#60")
          yield* box.Happen({ cue: "issue-closed" })
          yield* noticeOf("issueClosed", "acme/api#47")
          // Merged, and the issue it closes with it.
          yield* box.Happen({ cue: "merged" })
          yield* noticeOf("merged", pr)
          yield* noticeOf("issueClosed", "acme/api#41")
          yield* view((state) => itemOf(state, "mine", pr) === undefined)

          // Every notice says a reference, never a text a colleague wrote.
          const all = JSON.stringify(yield* until(core.WatchNotifications(), () => true))
          for (const text of ["Fix login redirect", "Export the audit log", "checked against"]) {
            assert.notInclude(all, text)
          }

          // Down, then back: what was read stays.
          yield* box.Happen({ cue: "github-down" })
          yield* until(core.WatchDataSources(), (some) =>
            some.some((one) => one.id === "github.synced:all" && one.state === "failing"),
          )
          assert.isDefined(itemOf(yield* view(() => true), "mine", "acme/api#38"))
          yield* box.Happen({ cue: "github-up" })
          yield* until(core.WatchDataSources(), (some) =>
            some.some((one) => one.id === "github.synced:all" && one.state === "ok"),
          )
        }),
      ),
  )

  it.live("finds the workspace of a pull request, a fork's too, and of an issue", () =>
    sandbox(
      "ready",
      Effect.gen(function* () {
        for (const [kind, id] of [
          ["github.pull_request", PR_42],
          ["github.pull_request", "PR_acme-api_45"],
          ["github.issue", "I_acme-api_47"],
        ] as const) {
          const { workspace } = yield* found(kind, id)
          assert.strictEqual(workspace._tag, "Found", id)
        }
        const fork = yield* found("github.pull_request", "PR_acme-api_45")
        assert.strictEqual(fork.values.source_branch, "typo-in-errors")
      }),
    ),
  )

  it.live("posts one review with its three comments, once I allow it, and records it", () =>
    sandbox(
      "ready",
      Effect.gen(function* () {
        const box = yield* sandboxClient
        const core = yield* coreClient
        yield* found("github.pull_request", "PR_acme-api_43")
        const { home } = yield* box.ListSandboxInfo()
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: join(home, "repos", "acme-api"),
          permissionMode: "auto",
          tools: ["github_post_review"],
        })
        const text = `call github_post_review ${JSON.stringify({
          target: "acme/api#43",
          comments: [1, 2, 3].map((line) => ({
            id: String(line),
            body: `About line ${line}.`,
            file: "src/cache.js",
            line,
          })),
        })}`
        const answer = (turns: number, allow: boolean) =>
          Effect.gen(function* () {
            yield* core.SendToSession({ id, text })
            const all = yield* until(core.WatchSessions(), (some: ReadonlyArray<Session>) =>
              some.some((one) => one.id === id && one.pending.length > 0),
            )
            const requestId = all.find((one) => one.id === id)?.pending[0]?.id ?? ""
            yield* core.AnswerPermission({
              id,
              requestId,
              decision: allow ? new Allow({ always: false }) : new Deny({ reason: "" }),
            })
            let finished = 0
            yield* core.WatchSession({ id }).pipe(
              Stream.takeUntil(
                ({ event }) => event._tag === "TurnFinished" && ++finished === turns,
              ),
              Stream.runDrain,
              Effect.timeout("20 seconds"),
            )
            return yield* box.ListFakeWrites({ plugin: "github" })
          })
        assert.deepStrictEqual(yield* answer(1, false), [])
        const writes = yield* answer(2, true)
        assert.deepStrictEqual(
          writes.map((one) => [one.kind, one.entity]),
          [["pull_request.review", { kind: "github.pull_request", id: "PR_acme-api_43" }]],
        )
        const { comments } = (writes[0]?.body ?? {}) as {
          readonly comments?: ReadonlyArray<unknown>
        }
        assert.lengthOf(comments ?? [], 3)
      }),
    ),
  )

  it.live("leaves `empty` to be connected, its fake served all the same", () =>
    sandbox(
      "empty",
      Effect.gen(function* () {
        const info = yield* (yield* sandboxClient).ListSandboxInfo()
        assert.isDefined(info.remotes.github)
        const github = yield* pluginClient(GitHubPlugin)
        const state = yield* until(github.WatchPullRequestViews(), () => true)
        assert.strictEqual(state._tag, "NotConfigured")
        const issues = yield* until(github.WatchIssues(), () => true)
        assert.strictEqual(issues._tag, "NotConfigured")
      }),
    ),
  )

  it.live("lets Claude sleep until the checks of `acme/api#42` fail, and wakes it then", () =>
    sandbox(
      "ready",
      Effect.gen(function* () {
        const box = yield* sandboxClient
        const core = yield* coreClient
        yield* found("github.pull_request", PR_42)
        const { home } = yield* box.ListSandboxInfo()
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: join(home, "repos", "acme-api"),
        })
        const sessionWhen = (when: (one: Session) => boolean) =>
          until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === id && when(one)),
          ).pipe(Effect.map((all) => all.find((one) => one.id === id)))
        yield* core.SendToSession({ id, text: "/conversation sleeps-on-checks" })
        const asleep = yield* sessionWhen((one) => one.sleep?.state === "asleep" && !one.live)
        assert.deepStrictEqual(asleep?.sleep?.until, {
          name: "github.pull_request.checksFinished",
          entity: { kind: "github.pull_request", id: PR_42 },
          where: "checks:failed",
        })
        yield* box.Happen({ cue: "checks-fail" })
        yield* sessionWhen(
          (one) => (one.sleep ?? null) === null && one.status === "idle" && one.wakesInARow === 1,
        )
      }),
    ),
  )
})
