import {
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  FakeWrites,
  SandboxControl,
} from "@daive/sdk/sandbox"
import { Clock, Effect, Layer, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { LinearMessages as M } from "../messages.ts"
import { LinearPlugin } from "../shared/index.ts"
import { answer } from "./fake.ts"
import {
  ASKED_AT_MOST,
  ASKED_KEY,
  Asked,
  down,
  FAKE_KEY,
  FakeLinear,
  initialWorld,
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
  ],
})
