import { defineCue, defineSandboxPlugin, FakeStore, SandboxControl } from "@daive/sdk/sandbox"
import { Clock, Effect, Layer, Schema, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { SlackMessages as M } from "../messages.ts"
import { SlackPlugin } from "../shared/index.ts"
import { answer } from "./fake.ts"
import {
  ASKED_KEY,
  Asked,
  FAKE_APP_TOKEN,
  FAKE_USER_TOKEN,
  FakeSlack,
  initialWorld,
  inMany,
  nowhere,
  revoked,
  WORLD_KEY,
  withoutScope,
} from "./world.ts"

/** The fake's world, made on first use, kept by the sandbox across its restarts. */
const world = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis
  return yield* (yield* FakeStore).ref(WORLD_KEY, FakeSlack, () => initialWorld(now))
})

/** How many times each method was asked: what the tests count. */
const asked = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref(ASKED_KEY, Asked, (): Asked => ({}))
})

/** Changes the world, then has the plugin read Slack again: what a cue shows, it shows now. */
const change = (f: (held: FakeSlack) => FakeSlack) =>
  Effect.gen(function* () {
    yield* SubscriptionRef.update(yield* world, f)
    yield* (yield* SandboxControl).refreshSources(SlackPlugin.id)
  })

/** What a call says, in its query or in its JSON body, as text. */
const paramsOf = (url: string, body: unknown): Readonly<Record<string, string>> => ({
  ...Object.fromEntries(new URL(url, "http://fake").searchParams),
  ...(typeof body === "object" && body !== null
    ? Object.fromEntries(Object.entries(body).map(([name, value]) => [name, String(value)]))
    : {}),
})

/** The fake Slack: `/api/<method>`, each answered from the world (`fake.ts`) and counted. */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    const counts = yield* asked
    return HttpRouter.add("*", "/api/:method", (request) =>
      Effect.gen(function* () {
        const method = new URL(request.url, "http://fake").pathname.split("/").at(-1) ?? ""
        const body =
          request.method === "POST"
            ? yield* request.json.pipe(Effect.orElseSucceed(() => null))
            : null
        yield* SubscriptionRef.update(counts, (all) => ({
          ...all,
          [method]: (all[method] ?? 0) + 1,
        }))
        const found = answer(yield* SubscriptionRef.get(held), {
          method,
          authorization: request.headers.authorization ?? null,
          params: paramsOf(request.url, body),
        })
        return HttpServerResponse.jsonUnsafe(found.body, { headers: found.headers })
      }),
    )
  }),
)

/** The pages the cues concern. */
const ROUTES = ["/*"]

const cues = [
  defineCue({
    name: "token-revoked",
    routes: ROUTES,
    description: M.text("cue.tokenRevoked"),
    run: () => change(revoked),
  }),
  defineCue({
    name: "scope-missing",
    routes: ROUTES,
    description: M.text("cue.scopeMissing"),
    args: Schema.Struct({ scope: Schema.optional(Schema.String) }),
    run: ({ scope }) => change((held) => withoutScope(held, scope ?? "groups:read")),
  }),
  defineCue({
    name: "empty",
    routes: ROUTES,
    description: M.text("cue.empty"),
    run: () => change(nowhere),
  }),
  defineCue({
    name: "many",
    routes: ROUTES,
    description: M.text("cue.many"),
    args: Schema.Struct({ count: Schema.Int }),
    run: ({ count }) => change((held) => inMany(held, count)),
  }),
]

/**
 * Slack in the sandbox: a fake workspace on 127.0.0.1. `ready` points the plugin at it with two
 * made-up tokens; `empty` leaves it to be connected.
 */
export default defineSandboxPlugin(SlackPlugin, {
  remote: { routes },
  seed: (seed) =>
    Effect.gen(function* () {
      yield* world
      if (seed.profile !== "ready" || seed.remoteUrl === null) return
      yield* seed.settings.save({ url: `${seed.remoteUrl}/api` })
      yield* seed.settings.secret(SlackPlugin.settings.userToken, FAKE_USER_TOKEN)
      yield* seed.settings.secret(SlackPlugin.settings.appToken, FAKE_APP_TOKEN)
    }),
  cues,
})
