import { type ServedFake, serveFake } from "@daive/sandbox/testing"
import type { RemoteError } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema, SubscriptionRef } from "effect"
import { FetchHttpClient } from "effect/http"
import slack from "../src/sandbox/index.ts"
import {
  ASKED_KEY,
  Asked,
  FAKE_USER_TOKEN,
  FakeSlack,
  initialWorld,
  inMany,
  ME,
  revoked,
  WORLD_KEY,
  withoutScope,
} from "../src/sandbox/world.ts"
import { makeWeb, type SlackConnection } from "../src/server/adapters/web.ts"
import { ChannelsAnswer } from "../src/server/domain/answers.ts"

/** The client on a fake of its own, its token in place as the vault would put it. */
const setup = Effect.gen(function* () {
  const fake = yield* serveFake(slack)
  const world = yield* fake.store.ref(WORLD_KEY, FakeSlack, () => initialWorld(Date.now()))
  const asked = yield* fake.store.ref(ASKED_KEY, Asked, (): Asked => ({}))
  const connection = connectionOf(fake, FAKE_USER_TOKEN)
  const web = yield* makeWeb.pipe(Effect.provide(FetchHttpClient.layer))
  return { fake, world, asked, connection, web }
})

const connectionOf = (fake: ServedFake, token: string): SlackConnection => ({
  url: `${fake.url}/api`,
  token: { _tag: "SecretHandle", name: "userToken", placeholder: token },
})

/** What went wrong, as the plugin may say it. */
const said = <A>(effect: Effect.Effect<A, RemoteError>) =>
  Effect.map(Effect.flip(effect), ({ reason, code }) => ({ reason, code }))

const Messages = Schema.Struct({
  messages: Schema.Array(Schema.Struct({ ts: Schema.String, user: Schema.String })),
})
const TYPES = { types: "public_channel,private_channel" }

describe("the client of Slack's Web API", () => {
  it.live("says who the token is, where, and what it may do", () =>
    Effect.gen(function* () {
      const { web, connection } = yield* setup
      const { space, me, scopes } = yield* web.identity(connection)
      assert.deepStrictEqual(
        [space, me],
        [
          { id: "T0ACME", name: "Acme", url: "https://acme.slack.com/" },
          { id: ME, name: "ada" },
        ],
      )
      assert.include(scopes, "groups:history")
      assert.notInclude(scopes, "im:history")
    }).pipe(Effect.scoped),
  )

  it.live("tells a refusal behind a 200 by its code: revoked, unknown, a scope missing", () =>
    Effect.gen(function* () {
      const { fake, web, connection, world, asked } = yield* setup
      const channels = web.pages(connection, "users.conversations", TYPES, ChannelsAnswer)
      assert.deepStrictEqual(yield* said(web.identity(connectionOf(fake, "another"))), {
        reason: "refused",
        code: "invalid_auth",
      })
      yield* SubscriptionRef.update(world, (held) => withoutScope(held, "groups:read"))
      assert.deepStrictEqual(yield* said(channels), { reason: "forbidden", code: "missing_scope" })
      yield* SubscriptionRef.update(world, revoked)
      assert.deepStrictEqual(yield* said(web.identity(connection)), {
        reason: "refused",
        code: "token_revoked",
      })
      // A refusal is an answer: it is not asked again.
      assert.deepStrictEqual(yield* SubscriptionRef.get(asked), {
        "auth.test": 2,
        "users.conversations": 1,
      })
    }).pipe(Effect.scoped),
  )

  it.live("reads a list to its end by the cursor, or says that it stopped before", () =>
    Effect.gen(function* () {
      const { web, connection, world, asked } = yield* setup
      const names = (options?: { readonly maxPages: number }) =>
        Effect.map(
          web.pages(connection, "users.conversations", TYPES, ChannelsAnswer, options),
          ({ pages, truncated }) => ({
            names: pages.flatMap((page) => page.channels.map((one) => one.name)),
            truncated,
          }),
        )
      // The five of the workspace, but the one I am not in.
      assert.deepStrictEqual(yield* names(), {
        names: ["incidents", "backend", "ops-secret", "acme-globex"],
        truncated: false,
      })
      yield* SubscriptionRef.update(world, (held) => inMany(held, 450))
      const all = yield* names()
      assert.strictEqual(new Set(all.names).size, 450)
      assert.isFalse(all.truncated)
      assert.strictEqual((yield* SubscriptionRef.get(asked))["users.conversations"], 4)
      const cut = yield* names({ maxPages: 2 })
      assert.deepStrictEqual([cut.names.length, cut.truncated], [400, true])
    }).pipe(Effect.scoped),
  )

  it.live("reads a channel, a thread and a person, and not what I cannot see", () =>
    Effect.gen(function* () {
      const { web, connection } = yield* setup
      const channel = "C0INCIDENTS"
      const history = yield* web.read(connection, "conversations.history", { channel }, Messages)
      // The replies of a thread are not in the history of its channel.
      assert.deepStrictEqual(
        history.messages.map((one) => one.user),
        ["U0LEO", "U0ANA"],
      )
      const ts = history.messages[0]?.ts ?? ""
      const thread = yield* web.read(connection, "conversations.replies", { channel, ts }, Messages)
      assert.deepStrictEqual(
        thread.messages.map((one) => one.user),
        ["U0LEO", "U0ANA", "U0LEO"],
      )
      const Named = Schema.Struct({ user: Schema.Struct({ real_name: Schema.String }) })
      const ana = yield* web.read(connection, "users.info", { user: "U0ANA" }, Named)
      assert.strictEqual(ana.user.real_name, "Ana Diaz")
      assert.deepStrictEqual(
        yield* said(web.read(connection, "conversations.history", { channel: "C0NONE" }, Messages)),
        { reason: "missing", code: "channel_not_found" },
      )
    }).pipe(Effect.scoped),
  )
})
