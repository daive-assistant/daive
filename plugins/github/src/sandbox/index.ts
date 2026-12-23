import {
  conversation,
  coreTools,
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  FakeWrites,
  type RepoSpec,
  SandboxControl,
  step,
} from "@daive/sdk/sandbox"
import { Clock, Effect, Layer, Schema, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { GitHubMessages as M } from "../messages.ts"
import { PLUGIN_ID } from "../shared/model.ts"
import { GitHubPlugin } from "../shared/plugin.ts"
import { DEFAULT_ISSUE_QUERIES, DEFAULT_SYNC_QUERIES } from "../shared/settings.ts"
import {
  ASSIGNED_REFERENCE,
  approved,
  CLOSED_REFERENCE,
  CONFORMANCE_CUES,
  CUE_REFERENCE,
  changed,
  changesRequested,
  checksFail,
  checksPass,
  checksRun,
  commitsPushed,
  conflicts,
  down,
  emptied,
  issueAssigned,
  issueClosed,
  limitHit,
  limitNear,
  MANY_AT_MOST,
  many,
  merged,
  optionalCheckFails,
  REPLY_REFERENCE,
  REVIEW_REFERENCE,
  reviewRequested,
  threadReplied,
  threadsAdded,
  up,
} from "./cues.ts"
import { answer } from "./fake.ts"
import { FakeWorld, type FakeWorld as FakeWorldType, WORLD_KEY } from "./state.ts"
import { BRANCHES, FAKE_TOKEN, initialWorld } from "./world.ts"

/** The fake's world, made on first use, kept by the sandbox across its restarts. */
const world = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis
  return yield* (yield* FakeStore).ref(WORLD_KEY, FakeWorld, () => initialWorld(now))
})

/** Changes the world, then has the plugin read GitHub again: what a cue shows, it shows now. */
const change = (f: (held: FakeWorldType, now: number) => FakeWorldType) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    yield* SubscriptionRef.update(yield* world, (held) => f(held, now))
    yield* (yield* SandboxControl).refreshSources(PLUGIN_ID)
  })

/**
 * The fake GitHub: one route that answers both its APIs from the world (`fake.ts`), at the
 * addresses of a server of its own (`/api/v3`, `/api/graphql`). A write it takes changes the world,
 * is recorded in `FakeWrites` for the Devtools, on its pull request or its issue, and has the plugin
 * read GitHub again, as a cue does; one it refuses changes nothing and is not recorded.
 */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    const writes = yield* FakeWrites
    const control = yield* SandboxControl
    return HttpRouter.add("*", "/api/*", (request) =>
      Effect.gen(function* () {
        const body = yield* request.json.pipe(Effect.orElseSucceed(() => null))
        const now = yield* Clock.currentTimeMillis
        const asked = {
          method: request.method,
          url: request.url,
          token: /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? null,
          host: request.headers.host ?? "127.0.0.1",
          body,
          now,
        }
        const found = answer(yield* SubscriptionRef.get(held), asked)
        // Only a write, or a new hour, changes the world: answered again on the world it changes.
        const settled =
          found.world === undefined
            ? found
            : yield* SubscriptionRef.modify(held, (current) => {
                const result = answer(current, asked)
                return [result, result.world ?? current]
              })
        if (settled.write !== undefined) {
          const { kind, entity, body: sent } = settled.write
          yield* writes.record({
            kind,
            entity: GitHubPlugin.entityOf(entity.kind, entity.id),
            body: sent,
          })
          yield* Effect.forkDetach(control.refreshSources(PLUGIN_ID))
        }
        return HttpServerResponse.jsonUnsafe(settled.body, {
          status: settled.status,
          ...(settled.headers === undefined ? {} : { headers: settled.headers }),
        })
      }),
    )
  }),
)

/** The pages the cues concern: the lists, and the page of a pull request or an issue. */
const ROUTES = ["/", "/pull-requests", "/pr/*"]
const ISSUE_ROUTES = ["/issues", "/issue/*"]
const EVERYWHERE = ["/*"]

/** A pull request's reference, as the cues take it. */
const Reference = Schema.optional(
  Schema.String.annotate({
    description: "A reference, `owner/repo#number`; the one the cue names when absent.",
  }),
)
const OnPullRequest = Schema.Struct({ reference: Reference })
const Someone = (absent: string) =>
  Schema.optional(
    Schema.String.annotate({ description: `A login of the world; ${absent} when absent.` }),
  )

/** The repository of `acme/api`, with the branches of its pull requests, the fork's as GitHub keeps it. */
const REPOSITORY: RepoSpec = {
  name: "api",
  group: "acme",
  // `api` is the folder of the core's own repository.
  folder: "acme-api",
  files: {
    "README.md": "# api\n\nThe API of Acme, a made-up company.\n",
    "src/server.js": 'export const framework = "express@4"\n',
    "src/errors.js": 'export const refused = "Not alowed"\n',
    "src/orders.js": "export const orders = (all) => all\n",
  },
  branches: [
    [BRANCHES[42], { "src/login.js": 'export const afterLogin = (next) => next ?? "/"\n' }],
    [BRANCHES[36], { "src/orders.js": "export const orders = (all) => all.slice(0, 50)\n" }],
    [BRANCHES[37], { "src/server.js": 'export const framework = "express@5"\n' }],
    [BRANCHES[39], { "src/tokens.js": "export const rotate = () => {}\n" }],
    [BRANCHES[43], { "src/cache.js": "export const cache = new Map()\n" }],
    [BRANCHES[57], { "src/audit.js": 'export const toCsv = (rows) => rows.join("\\n")\n' }],
    [BRANCHES[45], { "src/errors.js": 'export const refused = "Not allowed"\n' }],
  ].map(([name, files]) => ({
    name: name as string,
    files: files as Readonly<Record<string, string>>,
    pushed: true,
    ...(name === BRANCHES[45] ? { ref: "refs/pull/45/head" } : {}),
  })),
  // What `acme/api#37` conflicts with, for real.
  later: [
    {
      message: "Pin the framework",
      files: { "src/server.js": 'export const framework = "express@4.21"\n' },
    },
  ],
}

/**
 * Claude pushes a fix, then sleeps until the checks of `acme/api#42` fail, 45 minutes at most
 * (`daive happen checks-fail` wakes it); woken, it reads why.
 */
const SLEEPS_ON_CHECKS = conversation("sleeps-on-checks", {
  turns: [
    [
      step.say("I pushed the fix. I will wait for the checks of acme/api#42."),
      step.callDaive(coreTools.sleepUntil, {
        minutes: 45,
        event: "github.pull_request.checksFinished",
        about: CUE_REFERENCE,
        where: "checks:failed",
        note: "read the failed checks, fix, push again",
      }),
      step.say("Asleep until they fail, 45 minutes at most."),
    ],
    [step.say("Woken up: I read the failed checks of acme/api#42.")],
  ],
})

/**
 * GitHub in the sandbox: a fake server on 127.0.0.1, its world seeded with one pull request per
 * stage and a few issues, and cues that move them, or GitHub itself. `ready` connects the plugin to
 * it with a made-up token, allows it to write (each write of Claude still asks) and adds the
 * workspace `acme-api`, a clone of the fake's `acme/api`. `empty` leaves it to be connected.
 */
export default defineSandboxPlugin(GitHubPlugin, {
  remote: { routes },
  seed: (seed) =>
    Effect.gen(function* () {
      yield* world
      if (seed.profile !== "ready" || seed.remoteUrl === null) return
      // The searches written out, so the settings show what is copied.
      yield* seed.settings.save({
        url: seed.remoteUrl,
        syncQueries: [...DEFAULT_SYNC_QUERIES],
        issueQueries: [...DEFAULT_ISSUE_QUERIES],
        allowWrites: true,
      })
      yield* seed.settings.secret(GitHubPlugin.settings.token, FAKE_TOKEN)
      const path = yield* seed.repos.create(REPOSITORY)
      yield* seed.workspaces.add({ path, name: "acme-api" })
    }),
  conversations: [SLEEPS_ON_CHECKS],
  cues: [
    defineCue({
      name: "checks-fail",
      routes: ROUTES,
      description: M.text("cue.checksFail", { reference: CUE_REFERENCE }),
      args: Schema.Struct({
        reference: Reference,
        check: Schema.optional(
          Schema.String.annotate({ description: "The check that fails; e2e when absent." }),
        ),
      }),
      run: (args) => change((held, now) => checksFail(held, now, args)),
    }),
    defineCue({
      name: "checks-pass",
      routes: ROUTES,
      description: M.text("cue.checksPass", { reference: CUE_REFERENCE }),
      args: OnPullRequest,
      run: (args) => change((held, now) => checksPass(held, now, args)),
    }),
    defineCue({
      name: "checks-run",
      routes: ROUTES,
      description: M.text("cue.checksRun", { reference: CUE_REFERENCE }),
      args: OnPullRequest,
      run: (args) => change((held, now) => checksRun(held, now, args)),
    }),
    defineCue({
      name: "optional-check-fails",
      routes: ROUTES,
      description: M.text("cue.optionalCheckFails", { reference: CUE_REFERENCE }),
      args: OnPullRequest,
      run: (args) => change((held, now) => optionalCheckFails(held, now, args)),
    }),
    defineCue({
      name: "conflicts",
      routes: ROUTES,
      description: M.text("cue.conflicts", { reference: CUE_REFERENCE }),
      args: OnPullRequest,
      run: (args) => change((held, now) => conflicts(held, now, args)),
    }),
    defineCue({
      name: "approved",
      routes: ROUTES,
      description: M.text("cue.approved", { reference: CUE_REFERENCE }),
      args: Schema.Struct({ reference: Reference, by: Someone("alice") }),
      run: (args) => change((held, now) => approved(held, now, args)),
    }),
    defineCue({
      name: "changes-requested",
      routes: ROUTES,
      description: M.text("cue.changesRequested", { reference: CUE_REFERENCE }),
      args: OnPullRequest,
      run: (args) => change((held, now) => changesRequested(held, now, args)),
    }),
    defineCue({
      name: "review-requested",
      routes: ROUTES,
      description: M.text("cue.reviewRequested", { reference: REVIEW_REFERENCE }),
      args: Schema.Struct({
        title: Schema.optional(Schema.String),
        repository: Schema.optional(Schema.String),
        author: Someone("alice"),
        number: Schema.optional(Schema.Int),
        branch: Schema.optional(Schema.String),
        description: Schema.optional(Schema.String),
      }),
      run: (args) => change((held, now) => reviewRequested(held, now, args)),
    }),
    defineCue({
      name: "threads-added",
      routes: ROUTES,
      description: M.text("cue.threadsAdded", { reference: CUE_REFERENCE }),
      args: Schema.Struct({
        reference: Reference,
        author: Someone("bob"),
        threads: Schema.optional(
          Schema.Array(
            Schema.Struct({ path: Schema.String, line: Schema.Int, body: Schema.String }),
          ),
        ),
      }),
      run: (args) => change((held, now) => threadsAdded(held, now, args)),
    }),
    defineCue({
      name: "thread-replied",
      routes: ROUTES,
      description: M.text("cue.threadReplied", { reference: REPLY_REFERENCE }),
      args: Schema.Struct({
        reference: Reference,
        author: Someone("bob"),
        body: Schema.optional(Schema.String),
      }),
      run: (args) => change((held, now) => threadReplied(held, now, args)),
    }),
    defineCue({
      name: "commits-pushed",
      routes: ROUTES,
      description: M.text("cue.commitsPushed", { reference: CUE_REFERENCE }),
      args: Schema.Struct({
        reference: Reference,
        author: Someone("bob"),
        count: Schema.optional(
          Schema.Int.annotate({ description: "How many commits, 1 to 20; 1 when absent." }),
        ),
      }),
      run: (args) => change((held, now) => commitsPushed(held, now, args)),
    }),
    defineCue({
      name: "merged",
      routes: ROUTES,
      description: M.text("cue.merged", { reference: CUE_REFERENCE }),
      args: OnPullRequest,
      run: (args) => change((held, now) => merged(held, now, args)),
    }),
    defineCue({
      name: "issue-assigned",
      routes: ISSUE_ROUTES,
      description: M.text("cue.issueAssigned", { reference: ASSIGNED_REFERENCE }),
      run: () => change(issueAssigned),
    }),
    defineCue({
      name: "issue-closed",
      routes: ISSUE_ROUTES,
      description: M.text("cue.issueClosed", { reference: CLOSED_REFERENCE }),
      args: OnPullRequest,
      run: (args) => change((held, now) => issueClosed(held, now, args)),
    }),
    defineCue({
      name: "limit-near",
      routes: EVERYWHERE,
      description: M.text("cue.limitNear"),
      run: () => change(limitNear),
    }),
    defineCue({
      name: "limit-hit",
      routes: EVERYWHERE,
      description: M.text("cue.limitHit"),
      run: () => change(limitHit),
    }),
    defineCue({
      name: "github-down",
      routes: EVERYWHERE,
      description: M.text("cue.githubDown"),
      run: () => change(down),
    }),
    defineCue({
      name: "github-up",
      routes: EVERYWHERE,
      description: M.text("cue.githubUp"),
      run: () => change(up),
    }),
    // What `remoteConformance` plays (test/conformance.test.ts).
    defineCue({
      name: CONFORMANCE_CUES.empty.name,
      routes: ROUTES,
      description: M.text("cue.empty"),
      run: () => change(emptied),
    }),
    defineCue({
      name: CONFORMANCE_CUES.many.name,
      routes: ROUTES,
      description: M.text("cue.many"),
      args: Schema.Struct({
        count: Schema.Int.annotate({
          description: `How many pull requests to sync, 0 to ${MANY_AT_MOST}.`,
        }),
      }),
      run: (args) => change((held, now) => many(held, now, args)),
    }),
    defineCue({
      name: CONFORMANCE_CUES.change.name,
      routes: ROUTES,
      description: M.text("cue.change", { reference: CUE_REFERENCE }),
      args: Schema.Struct({
        text: Schema.String.annotate({ description: "What Bob writes, and the new title." }),
      }),
      run: (args) => change((held, now) => changed(held, now, args)),
    }),
  ],
})
