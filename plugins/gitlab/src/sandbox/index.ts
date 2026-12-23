import {
  conversation,
  coreTools,
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  FakeWrites,
  SandboxControl,
  step,
} from "@daive/sdk/sandbox"
import { Clock, Effect, Layer, Schema, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { GitLabMessages } from "../messages.ts"
import { DEFAULT_SYNC_QUERIES } from "../shared/filter.ts"
import { GitLabPlugin } from "../shared/plugin.ts"
import {
  approved,
  CONFORMANCE_CUES,
  CUE_REFERENCE,
  changed,
  childPipelineEnds,
  commitsPushed,
  conflicts,
  down,
  emptied,
  MANY_AT_MOST,
  many,
  merged,
  opened,
  pipelineFails,
  pipelinePasses,
  pipelineRuns,
  REPLY_REFERENCE,
  REVIEW_REFERENCE,
  reviewRequested,
  reviewRequestedWith,
  threadReplied,
  threadsAdded,
  up,
} from "./cues.ts"
import { answer, type FakeAnswer, tokenOf, write } from "./fake.ts"
import { FakeWorld, type FakeWorld as FakeWorldType, WORLD_KEY } from "./state.ts"
import { FAKE_TOKEN, initialWorld } from "./world.ts"

/** The fake's answer as an HTTP response. */
const respond = (found: FakeAnswer) =>
  HttpServerResponse.jsonUnsafe(found.body, {
    status: found.status,
    ...(found.headers === undefined ? {} : { headers: found.headers }),
  })

/** The fake's world, made on first use, kept by the sandbox across its restarts. */
const world = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis
  return yield* (yield* FakeStore).ref(WORLD_KEY, FakeWorld, () => initialWorld(now))
})

/** A merge request's reference, as the cues take it: `team/web!12`. */
const Reference = Schema.String.annotate({
  description: "A merge request's reference, `group/project!iid`; team/api!42 when absent.",
})

/** Changes the world, then has the plugin read GitLab again: what a cue shows, it shows now. */
const change = (f: (held: FakeWorldType, now: number) => FakeWorldType) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    yield* SubscriptionRef.update(yield* world, (held) => f(held, now))
    yield* (yield* SandboxControl).refreshSources("gitlab")
  })

/**
 * The fake GitLab: one route that answers every API path from the world (`fake.ts`). A write it
 * takes (one of those the plugin sends: a thread, a comment, a draft note, labels, a job started…)
 * changes the world, is recorded in `FakeWrites` for the Devtools by its kind (`merge_request.note`,
 * `job.play`…) on its merge request, and has the plugin read GitLab again, as a cue does; one it
 * refuses changes nothing and is not recorded.
 */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    const writes = yield* FakeWrites
    const control = yield* SandboxControl
    return HttpRouter.add("*", "/api/v4/*", (request) =>
      Effect.gen(function* () {
        const asked = {
          method: request.method,
          url: request.url,
          token: tokenOf(request.headers),
          host: request.headers.host ?? "127.0.0.1",
        }
        if (request.method === "GET" || request.method === "HEAD") {
          return respond(answer(yield* SubscriptionRef.get(held), asked))
        }
        const body = yield* request.json.pipe(Effect.orElseSucceed(() => null))
        const now = new Date(yield* Clock.currentTimeMillis).toISOString()
        const written = yield* SubscriptionRef.modify(held, (current) => {
          const result = write(current, { ...asked, body }, now)
          return [result, result.world ?? current]
        })
        if (written.write !== undefined) {
          yield* writes.record({
            kind: written.write.kind,
            entity: GitLabPlugin.entityOf("merge_request", written.write.mr.id),
            body: written.write.body,
          })
          yield* Effect.forkDetach(control.refreshSources(GitLabPlugin.id))
        }
        return respond(written.answer)
      }),
    )
  }),
)

/** What a cue that opens a merge request may say of it. */
const OPENED = Schema.Struct({
  title: Schema.optional(Schema.String),
  project: Schema.optional(Schema.String),
  author: Schema.optional(Schema.String),
  iid: Schema.optional(Schema.Int),
  branch: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
})

/** The pages the cues concern: the list and the page of a merge request. */
const ROUTES = ["/", "/merge-requests", "/mr/*"]

/**
 * GitLab in the sandbox: a fake instance on 127.0.0.1, its world seeded with one merge request
 * per stage, and cues that move `team/api!42` or the merge request they name, or take GitLab down.
 * `ready` connects the plugin to it with a made-up token and allows it to post (each post still
 * asks); the core's own `ready` workspace, `api`, has the fake's `team/api` as its remote, so that a
 * merge request of it finds its workspace. `empty` leaves it to be connected.
 */
/**
 * Claude pushes a fix, then sleeps until the pipeline of `team/api!42` fails, 45 minutes at most
 * (`daive happen pipeline-fails` wakes it); woken, it reads why.
 */
const SLEEPS_ON_PIPELINE = conversation("sleeps-on-pipeline", {
  turns: [
    [
      step.say("I pushed the fix. I will wait for the pipeline of team/api!42."),
      step.callDaive(coreTools.sleepUntil, {
        minutes: 45,
        event: "gitlab.merge_request.pipelineFinished",
        about: "team/api!42",
        where: "pipeline:failed",
        note: "read the failed jobs, fix, push again",
      }),
      step.say("Asleep until it fails, 45 minutes at most."),
    ],
    [step.say("Woken up: I read the failed jobs of team/api!42.")],
  ],
})

export default defineSandboxPlugin(GitLabPlugin, {
  remote: { routes },
  seed: (seed) =>
    Effect.gen(function* () {
      yield* world
      if (seed.profile !== "ready" || seed.remoteUrl === null) return
      // The sync queries written out, so the settings show what is synced.
      yield* seed.settings.save({
        url: seed.remoteUrl,
        syncQueries: [...DEFAULT_SYNC_QUERIES],
        allowWrites: true,
      })
      yield* seed.settings.secret(GitLabPlugin.settings.token, FAKE_TOKEN)
    }),
  conversations: [SLEEPS_ON_PIPELINE],
  cues: [
    defineCue({
      name: "pipeline-fails",
      routes: ROUTES,
      description: GitLabMessages.text("cue.pipelineFails", { reference: CUE_REFERENCE }),
      args: Schema.Struct({
        reference: Schema.optional(Reference),
        job: Schema.optional(
          Schema.String.annotate({ description: "The job that fails; unit when absent." }),
        ),
      }),
      run: (args) => change((held, now) => pipelineFails(held, now, args)),
    }),
    defineCue({
      name: "pipeline-passes",
      routes: ROUTES,
      description: GitLabMessages.text("cue.pipelinePasses", { reference: CUE_REFERENCE }),
      args: Schema.Struct({ reference: Schema.optional(Reference) }),
      run: (args) => change((held, now) => pipelinePasses(held, now, args)),
    }),
    defineCue({
      name: "pipeline-runs",
      routes: ROUTES,
      description: GitLabMessages.text("cue.pipelineRuns"),
      args: Schema.Struct({ reference: Reference }),
      run: (args) => change((held, now) => pipelineRuns(held, now, args)),
    }),
    defineCue({
      name: "child-pipeline-ends",
      routes: ROUTES,
      description: GitLabMessages.text("cue.childPipelineEnds"),
      args: Schema.Struct({
        reference: Reference,
        status: Schema.optional(Schema.Literals(["success", "failed"])),
      }),
      run: (args) => change((held, now) => childPipelineEnds(held, now, args)),
    }),
    defineCue({
      name: "approved",
      routes: ROUTES,
      description: GitLabMessages.text("cue.approved"),
      args: Schema.Struct({
        reference: Reference,
        by: Schema.String.annotate({ description: "Who approves: a username of the world." }),
      }),
      run: (args) => change((held, now) => approved(held, now, args)),
    }),
    defineCue({
      name: "conflicts",
      routes: ROUTES,
      description: GitLabMessages.text("cue.conflicts", { reference: CUE_REFERENCE }),
      args: Schema.Struct({ reference: Schema.optional(Reference) }),
      run: (args) => change((held, now) => conflicts(held, now, args)),
    }),
    defineCue({
      name: "merged",
      routes: ROUTES,
      description: GitLabMessages.text("cue.merged", { reference: CUE_REFERENCE }),
      args: Schema.Struct({ reference: Schema.optional(Reference) }),
      run: (args) => change((held, now) => merged(held, now, args)),
    }),
    defineCue({
      name: "review-requested",
      routes: ROUTES,
      description: GitLabMessages.text("cue.reviewRequested", { reference: REVIEW_REFERENCE }),
      // None: team/api!57, once. Any: a new merge request to review, as they say.
      args: OPENED,
      run: (args) =>
        change((held, now) =>
          Object.values(args).some((value) => value !== undefined)
            ? reviewRequestedWith(held, now, args)
            : reviewRequested(held, now),
        ),
    }),
    defineCue({
      name: "opened",
      routes: ROUTES,
      description: GitLabMessages.text("cue.opened"),
      args: OPENED,
      run: (args) => change((held, now) => opened(held, now, args)),
    }),
    defineCue({
      name: "threads-added",
      routes: ROUTES,
      description: GitLabMessages.text("cue.threadsAdded", { reference: CUE_REFERENCE }),
      args: Schema.Struct({
        reference: Schema.optional(Reference),
        author: Schema.optional(
          Schema.String.annotate({ description: "Who opens them; bob when absent." }),
        ),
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
      description: GitLabMessages.text("cue.threadReplied", { reference: REPLY_REFERENCE }),
      args: Schema.Struct({
        reference: Schema.optional(
          Schema.String.annotate({
            description: `A merge request's reference, \`group/project!iid\`; ${REPLY_REFERENCE} when absent.`,
          }),
        ),
        discussion: Schema.optional(
          Schema.String.annotate({
            description: "The discussion's id; the newest unresolved thread when absent.",
          }),
        ),
        author: Schema.optional(
          Schema.String.annotate({ description: "Who replies; bob when absent." }),
        ),
        body: Schema.optional(Schema.String),
      }),
      run: (args) => change((held, now) => threadReplied(held, now, args)),
    }),
    defineCue({
      name: "commits-pushed",
      routes: ROUTES,
      description: GitLabMessages.text("cue.commitsPushed", { reference: CUE_REFERENCE }),
      args: Schema.Struct({
        reference: Schema.optional(Reference),
        author: Schema.optional(
          Schema.String.annotate({ description: "Who pushes; bob when absent." }),
        ),
        count: Schema.optional(
          Schema.Int.annotate({ description: "How many commits, 1 to 20; 1 when absent." }),
        ),
      }),
      run: (args) => change((held, now) => commitsPushed(held, now, args)),
    }),
    defineCue({
      name: "gitlab-down",
      routes: ROUTES,
      description: GitLabMessages.text("cue.gitlabDown"),
      run: () => change(down),
    }),
    defineCue({
      name: "gitlab-up",
      routes: ROUTES,
      description: GitLabMessages.text("cue.gitlabUp"),
      run: () => change(up),
    }),
    // What `remoteConformance` plays (test/conformance.test.ts).
    defineCue({
      name: CONFORMANCE_CUES.empty.name,
      routes: ROUTES,
      description: GitLabMessages.text("cue.empty"),
      run: () => change(emptied),
    }),
    defineCue({
      name: CONFORMANCE_CUES.many.name,
      routes: ROUTES,
      description: GitLabMessages.text("cue.many"),
      args: Schema.Struct({
        count: Schema.Int.annotate({
          description: `How many merge requests to sync, 0 to ${MANY_AT_MOST}.`,
        }),
      }),
      run: (args) => change((held, now) => many(held, now, args)),
    }),
    defineCue({
      name: CONFORMANCE_CUES.change.name,
      routes: ROUTES,
      description: GitLabMessages.text("cue.change", { reference: CUE_REFERENCE }),
      args: Schema.Struct({
        text: Schema.String.annotate({ description: "What Bob writes, and the new title." }),
      }),
      run: (args) => change((held, now) => changed(held, now, args)),
    }),
  ],
})
