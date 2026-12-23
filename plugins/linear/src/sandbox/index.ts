import { toolOf } from "@daive/sdk/plugin"
import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  FakeWrites,
  SandboxControl,
  step,
} from "@daive/sdk/sandbox"
import { Clock, Effect, Layer, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { LinearMessages as M } from "../messages.ts"
import { LinearPlugin } from "../shared/index.ts"
import { answer } from "./fake.ts"
import { spaceAuthor } from "./spaceAuthor.ts"
import {
  ASKED_AT_MOST,
  ASKED_KEY,
  Asked,
  down,
  FAKE_KEY,
  FakeLinear,
  initialWorld,
  issueAssigned,
  issueCanceled,
  issueCommented,
  issueDescriptionEdited,
  issueMovedTeam,
  issueStateChanged,
  issueUnblocked,
  many,
  rateLimited,
  readOnly,
  up,
  WORLD_KEY,
} from "./world.ts"

/** The fake's world, made on first use, kept by the sandbox across its restarts. */
const world = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis
  return yield* (yield* FakeStore).ref(WORLD_KEY, FakeLinear, () => initialWorld(now))
})

/** What the fake was asked, the latest last: what the tests count. */
const asked = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref(ASKED_KEY, Asked, () => [])
})

/** Changes the world, then has the plugin read Linear again: what a cue shows, it shows now. */
const change = (f: (held: FakeLinear, now: number) => FakeLinear) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    yield* SubscriptionRef.update(yield* world, (held) => f(held, now))
    yield* (yield* SandboxControl).refreshSources(LinearPlugin.id)
  })

/**
 * The fake Linear: `POST /graphql`, every operation answered from the world (`fake.ts`); a
 * mutation it takes is recorded in `FakeWrites` for the Devtools, by its operation.
 */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    const log = yield* asked
    const writes = yield* FakeWrites
    return HttpRouter.add("POST", "/graphql", (request) =>
      Effect.gen(function* () {
        const body = yield* request.json.pipe(Effect.orElseSucceed(() => null))
        const now = yield* Clock.currentTimeMillis
        const found = yield* SubscriptionRef.modify(held, (current) => {
          const result = answer(current, {
            authorization: request.headers.authorization ?? null,
            body,
            now,
          })
          return [result, result.world]
        })
        if (found.asked !== null) {
          const one = found.asked
          yield* SubscriptionRef.update(log, (all) => [...all, one].slice(-ASKED_AT_MOST))
        }
        if (found.wrote !== null) {
          yield* writes.record({ kind: found.wrote.operation, body: found.wrote.variables })
        }
        return HttpServerResponse.jsonUnsafe(found.body, {
          status: found.status,
          headers: found.headers,
        })
      }),
    )
  }),
)

/** The pages the cues concern. */
const ROUTES = ["/*"]

/** Ana moves `ENG-31` to Canceled while Claude works on it: what `works-on-issue` waits for. */
const canceled = defineCue({
  name: "issue-canceled",
  routes: ROUTES,
  description: M.text("cue.issueCanceled"),
  run: () => change(issueCanceled),
})

/**
 * Linear in the sandbox: a fake workspace on 127.0.0.1, two teams and sixty issues. `ready` points
 * the plugin at it with a made-up key, writing on, and adds the folder `app` (remote `acme/app`),
 * where `ENG-40` is worked on in a worktree of its branch; `empty` leaves it to be connected.
 */
export default defineSandboxPlugin(LinearPlugin, {
  remote: { routes },
  seed: (seed) =>
    Effect.gen(function* () {
      yield* world
      if (seed.profile !== "ready" || seed.remoteUrl === null) return
      // Writing on, as GitLab's: my changes leave at once, Claude's still ask.
      yield* seed.settings.save({ url: `${seed.remoteUrl}/graphql`, allowWrites: true })
      yield* seed.settings.secret(LinearPlugin.settings.apiKey, FAKE_KEY)
      // The folder `app`, where ENG's issues start, beside the core's: `ENG-40` is worked on there, in a
      // worktree of its branch, so that `Start` on `ENG-41`, which it blocks, starts from it.
      const app = yield* seed.repos.create({
        name: "app",
        group: "acme",
        files: {
          "README.md": "# app\n\nThe app the ENG issues are about.\n",
          "src/import.ts": "export const importFiles = (files: ReadonlyArray<string>) => files\n",
        },
      })
      const workspace = yield* seed.workspaces.add({ path: app, name: "app" })
      yield* seed.sessions.create({
        workspace: workspace.id,
        title: "ENG-40 Reject empty files",
        isolated: true,
      })
    }),
  cues: [
    defineCue({
      name: "many",
      routes: ROUTES,
      description: M.text("cue.many"),
      run: () => change(many),
    }),
    defineCue({
      name: "linear-rate-limited",
      routes: ROUTES,
      description: M.text("cue.rateLimited"),
      run: () => change(rateLimited),
    }),
    defineCue({
      name: "linear-key-read-only",
      routes: ROUTES,
      description: M.text("cue.readOnly"),
      run: () => change(readOnly),
    }),
    defineCue({
      name: "linear-down",
      routes: ROUTES,
      description: M.text("cue.down"),
      run: () => change(down),
    }),
    defineCue({
      name: "linear-up",
      routes: ROUTES,
      description: M.text("cue.up"),
      run: () => change(up),
    }),
    canceled,
    defineCue({
      name: "issue-description-edited",
      routes: ROUTES,
      description: M.text("cue.issueDescriptionEdited"),
      run: () => change(issueDescriptionEdited),
    }),
    defineCue({
      name: "issue-state-changed",
      routes: ROUTES,
      description: M.text("cue.issueStateChanged"),
      run: () => change(issueStateChanged),
    }),
    defineCue({
      name: "issue-assigned",
      routes: ROUTES,
      description: M.text("cue.issueAssigned"),
      run: () => change(issueAssigned),
    }),
    defineCue({
      name: "issue-unblocked",
      routes: ROUTES,
      description: M.text("cue.issueUnblocked"),
      run: () => change(issueUnblocked),
    }),
    defineCue({
      name: "issue-commented",
      routes: ROUTES,
      description: M.text("cue.issueCommented"),
      run: () => change(issueCommented),
    }),
    defineCue({
      name: "issue-moved-team",
      routes: ROUTES,
      description: M.text("cue.issueMovedTeam"),
      run: () => change(issueMovedTeam),
    }),
  ],
  // `Start` on an issue: Claude reads it, asks me a question, then works until Linear moves.
  conversations: [
    spaceAuthor,
    conversation("works-on-issue", {
      plays: { action: "session:isolated" },
      turns: [
        [
          step.say("I will read the issue first."),
          step.callDaive(toolOf("linear", "read_issue"), {}),
          step.askQuestion(
            [
              {
                question: "Should the export keep the filters of the list?",
                header: "Filters",
                options: [
                  { label: "Keep them", description: "Export what the list shows." },
                  { label: "Drop them", description: "Export every row." },
                ],
              },
            ],
            [
              step.say("Working on it."),
              step.waitCue(canceled),
              step.say("Linear moved: I stop here."),
            ],
          ),
        ],
      ],
    }),
  ],
})
