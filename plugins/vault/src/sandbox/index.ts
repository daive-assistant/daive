import {
  conversation,
  coreTools,
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  step,
} from "@daive/sdk/sandbox"
import { Clock, Effect, Layer, Schema, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { VaultMessages as M } from "../messages.ts"
import { Vault } from "../shared/plugin.ts"

/** What the seed's bridge opens the fake Infisical with. */
export const FAKE_IDENTITY = { clientId: "sandbox-client", clientSecret: "sandbox-client-secret" }
const FAKE_PROJECT = "acme"

/** What the fake Infisical holds, and what the fake service Acme, beside it, took. */
const World = Schema.Struct({
  /** The value of `dev/acme/ACME_TOKEN`: the token Acme asks for. */
  token: Schema.String,
  /** The sessions it opened, by their token. */
  sessions: Schema.Array(Schema.String),
  /** It refuses the identity. */
  revoked: Schema.Boolean,
  logins: Schema.Int,
  deploys: Schema.Array(Schema.String),
})
type World = typeof World.Type

const world = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref("world", World, () => ({
    token: "acme-sandbox-token-1",
    sessions: [],
    revoked: false,
    logins: 0,
    deploys: ["main at 9f1c2ab"],
  }))
})

const change = (f: (held: World) => World) =>
  Effect.flatMap(world, (held) => SubscriptionRef.update(held, f))

const json = (body: unknown, status = 200) =>
  Effect.succeed(HttpServerResponse.jsonUnsafe(body, { status }))

const Login = Schema.Struct({ clientId: Schema.String, clientSecret: Schema.String })

/** Infisical, as far as the bridge speaks it; then Acme, which wants the token Infisical holds. */
const routes = Layer.unwrap(
  Effect.map(world, (held) =>
    Layer.mergeAll(
      HttpRouter.add("POST", "/api/v1/auth/universal-auth/login", (request) =>
        Effect.gen(function* () {
          const given = yield* Schema.decodeUnknownEffect(Login)(yield* request.json)
          const { revoked, logins } = yield* SubscriptionRef.get(held)
          const known =
            given.clientId === FAKE_IDENTITY.clientId &&
            given.clientSecret === FAKE_IDENTITY.clientSecret
          if (revoked || !known) return yield* json({ message: "Invalid credentials" }, 401)
          const accessToken = `session-${logins + 1}`
          yield* SubscriptionRef.update(held, (now) => ({
            ...now,
            logins: logins + 1,
            sessions: [...now.sessions, accessToken],
          }))
          return yield* json({ accessToken, expiresIn: 7200, tokenType: "Bearer" })
        }).pipe(Effect.catch(() => json({ message: "Bad request" }, 400))),
      ),
      HttpRouter.add("GET", "/api/v4/secrets/:name", (request) =>
        Effect.gen(function* () {
          const { sessions, token } = yield* SubscriptionRef.get(held)
          const opened = sessions.some((one) => request.headers.authorization === `Bearer ${one}`)
          if (!opened) return yield* json({ message: "Token expired" }, 401)
          const url = new URL(request.url, "http://fake")
          const asked = [
            url.searchParams.get("projectId"),
            url.searchParams.get("environment"),
            url.searchParams.get("secretPath"),
            url.pathname.split("/").at(-1),
          ]
          return asked.join(" ") === `${FAKE_PROJECT} dev /acme ACME_TOKEN`
            ? yield* json({ secret: { secretKey: "ACME_TOKEN", secretValue: token } })
            : yield* json({ message: "Secret not found" }, 404)
        }),
      ),
      HttpRouter.add("GET", "/acme/deploys", (request) =>
        Effect.flatMap(SubscriptionRef.get(held), ({ token, deploys }) =>
          request.headers.authorization === `Bearer ${token}`
            ? json({ deploys })
            : json({ message: "Unauthorized" }, 401),
        ),
      ),
      HttpRouter.add("POST", "/acme/deploys", (request) =>
        Effect.gen(function* () {
          const { token } = yield* SubscriptionRef.get(held)
          if (request.headers.authorization !== `Bearer ${token}`) {
            return yield* json({ message: "Unauthorized" }, 401)
          }
          const deploy = yield* request.text
          yield* SubscriptionRef.update(held, (now) => ({
            ...now,
            deploys: [...now.deploys, deploy],
          }))
          return yield* json({ deployed: deploy }, 201)
        }).pipe(Effect.catch(() => json({ message: "Bad request" }, 400))),
      ),
    ),
  ),
)

const ACME = `{remote:${Vault.id}}/acme/deploys`
const headers = { authorization: "Bearer {{ACME_TOKEN}}" }

/** Claude uses the token of Acme without ever having it: a read, then a write I am shown. */
const deploys = conversation("uses-a-secret", {
  turns: [
    [
      step.say("I look at which secrets I may use, then at what Acme deployed."),
      step.callDaive(coreTools.listSecrets, {}),
      step.callDaive(coreTools.readWithSecret, { url: ACME, headers }),
      step.say("I ask Acme to deploy main: you see the request before it leaves."),
      step.callDaive(coreTools.writeWithSecret, {
        method: "POST",
        url: ACME,
        headers: { ...headers, "content-type": "text/plain" },
        body: "main at 41d07be",
      }),
      step.say("Done."),
    ],
  ],
})

export const cues = {
  rotate: defineCue({
    name: "rotate",
    description: M.text("cue.rotate"),
    run: () =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        change((held) => ({ ...held, token: `acme-sandbox-token-${now}` })),
      ),
  }),
  revoke: defineCue({
    name: "revoke",
    description: M.text("cue.revoke"),
    // Its open sessions end with it, as when an identity is deleted.
    run: () => change((held) => ({ ...held, revoked: true, sessions: [] })),
  }),
  restore: defineCue({
    name: "restore",
    description: M.text("cue.restore"),
    run: () => change((held) => ({ ...held, revoked: false })),
  }),
}

export default defineSandboxPlugin(Vault, {
  remote: { routes },
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.profile !== "ready" || seed.remoteUrl === null) return
      const bridge = yield* seed.secrets.bridge({
        type: "infisical",
        label: "Infisical",
        settings: { url: seed.remoteUrl, projectId: FAKE_PROJECT, ...FAKE_IDENTITY },
      })
      yield* seed.secrets.put({
        name: "ACME_TOKEN",
        value: { bridge, reference: "dev/acme/ACME_TOKEN" },
        destinations: [seed.remoteUrl],
        claude: true,
      })
    }),
  cues: Object.values(cues),
  conversations: [deploys],
})
