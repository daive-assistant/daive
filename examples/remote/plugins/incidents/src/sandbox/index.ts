import { defineCue, defineSandboxPlugin, FakeStore, SandboxControl } from "@daive/sdk/sandbox"
import { Clock, Effect, Layer, Schema, SubscriptionRef } from "effect"
import { HttpRouter, type HttpServerRequest, HttpServerResponse } from "effect/http"
import { IncidentsMessages as M } from "../messages.ts"
import { Incident, Incidents } from "../shared/plugin.ts"

/** The made-up token the seed saves, and the one the fake accepts. */
const FAKE_TOKEN = "sandbox-token"

/** The fake status page's world, kept in the sandbox's home: its open incidents. */
const World = Schema.Struct({ incidents: Schema.Array(Incident) })
type World = typeof World.Type

const open = (id: string, title: string, impact: Incident["impact"], startedAt: string) =>
  ({ id, title, impact, status: "open", startedAt }) satisfies Incident

const world = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref("world", World, () => ({
    incidents: [
      open("1", "Logins are slow", "minor", "2026-12-01T09:00:00Z"),
      open("2", "The API answers 500", "major", "2026-12-02T09:00:00Z"),
    ],
  }))
})

/** Changes the world, then has the plugin read it again: what a cue shows, it shows now. */
const change = (f: (held: World, now: string) => World) =>
  Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis).toISOString()
    yield* SubscriptionRef.update(yield* world, (held) => f(held, now))
    yield* (yield* SandboxControl).refreshSources(Incidents.id)
  })

/** Answers `body` to the fake's token, 401 to anything else. */
const authorized = (request: HttpServerRequest.HttpServerRequest, body: Effect.Effect<unknown>) =>
  request.headers.authorization === `Bearer ${FAKE_TOKEN}`
    ? Effect.map(body, (json) => HttpServerResponse.jsonUnsafe(json))
    : Effect.succeed(HttpServerResponse.jsonUnsafe({}, { status: 401 }))

/** `GET /api/me`, and `GET /api/incidents` page by page (`page`, `per_page`). */
const routes = Layer.unwrap(
  Effect.map(world, (held) =>
    Layer.mergeAll(
      HttpRouter.add("GET", "/api/me", (request) =>
        authorized(request, Effect.succeed({ name: "Ada" })),
      ),
      HttpRouter.add("GET", "/api/incidents", (request) => {
        const query = new URL(request.url, "http://fake").searchParams
        const [page, per] = [Number(query.get("page") ?? 1), Number(query.get("per_page") ?? 100)]
        const listed = Effect.map(SubscriptionRef.get(held), (now) =>
          now.incidents.slice((page - 1) * per, page * per),
        )
        return authorized(request, listed)
      }),
    ),
  ),
)

/** What `remoteConformance` plays (test/incidents.test.ts), and anyone in the Devtools. */
export const cues = {
  empty: defineCue({
    name: "empty",
    description: M.text("cue.empty"),
    run: () => change(() => ({ incidents: [] })),
  }),
  many: defineCue({
    name: "many",
    description: M.text("cue.many"),
    args: Schema.Struct({ count: Schema.Int }),
    run: ({ count }) =>
      change((_, now) => ({
        incidents: Array.from({ length: count }, (_, n) =>
          open(`m${n}`, `Incident ${n}`, "minor", now),
        ),
      })),
  }),
  change: defineCue({
    name: "incident-opens",
    description: M.text("cue.change"),
    args: Schema.Struct({ text: Schema.String }),
    run: ({ text }) =>
      change((held, now) => ({
        incidents: [...held.incidents, open(`${held.incidents.length + 1}`, text, "major", now)],
      })),
  }),
}

export default defineSandboxPlugin(Incidents, {
  remote: { routes },
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.profile !== "ready" || seed.remoteUrl === null) return
      yield* seed.settings.save({ url: seed.remoteUrl })
      yield* seed.settings.secret(Incidents.settings.token, FAKE_TOKEN)
    }),
  cues: Object.values(cues),
})
