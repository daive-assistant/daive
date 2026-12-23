import {
  FAKE_APP_TOKEN,
  FAKE_USER_TOKEN,
  type FakeChannel,
  type FakeMessage,
  type FakeSlack,
} from "./world.ts"

/** How the fake Slack answers its Web API, from its world (pure). */

/** A call as the fake received it. */
export interface FakeCall {
  readonly method: string
  readonly authorization: string | null
  readonly params: Readonly<Record<string, string>>
}

type Answer = Readonly<Record<string, unknown>>

const refused = (error: string, more: Answer = {}): Answer => ({ ok: false, error, ...more })

/** At most this many items a page, as Slack caps it, whatever is asked. */
const MOST = 200

/** The page of `items` the call asks for, under `name`, with the cursor of the next one. */
const paged = (name: string, items: ReadonlyArray<unknown>, params: FakeCall["params"]): Answer => {
  const from = Number(/^at:(\d+)$/.exec(params.cursor ?? "")?.[1] ?? 0)
  const to = from + Math.min(Number(params.limit ?? 100), MOST)
  const more = to < items.length
  return {
    ok: true,
    [name]: items.slice(from, to),
    has_more: more,
    response_metadata: { next_cursor: more ? `at:${to}` : "" },
  }
}

/** The scope a read of a channel needs. */
const historyScopeOf = (channel: FakeChannel) =>
  channel.private ? "groups:history" : "channels:history"

/** A message as Slack gives it, with its thread when it starts one. */
const messageOf = (world: FakeSlack, message: FakeMessage): Answer => {
  const replies = world.messages.filter(
    (one) => one.channel === message.channel && one.thread === message.ts,
  )
  return {
    type: "message",
    user: message.user,
    text: message.text,
    ts: message.ts,
    ...(message.thread === null ? {} : { thread_ts: message.thread }),
    ...(replies.length === 0
      ? {}
      : {
          thread_ts: message.ts,
          reply_count: replies.length,
          latest_reply: replies
            .map((one) => one.ts)
            .toSorted()
            .at(-1),
        }),
  }
}

/** The one method that writes. */
export const POST = "chat.postMessage"

/** What it answers of the message it took: mine, with the mark of the app. */
export const postedAnswer = (message: FakeMessage): Answer => ({
  ok: true,
  channel: message.channel,
  ts: message.ts,
  message: {
    type: "message",
    user: message.user,
    bot_id: "B0DAIVE",
    app_id: "A0DAIVE",
    text: message.text,
    ts: message.ts,
    ...(message.thread === null ? {} : { thread_ts: message.thread }),
  },
})

const METHODS: Readonly<
  Record<
    string,
    (world: FakeSlack, params: FakeCall["params"], needs: (scope: string) => void) => Answer
  >
> = {
  "auth.test": (world) => ({
    ok: true,
    url: world.space.url,
    team: world.space.name,
    team_id: world.space.id,
    user: world.users.find((one) => one.id === world.me)?.handle ?? world.me,
    user_id: world.me,
  }),

  "users.conversations": (world, params, needs) => {
    const types = (params.types ?? "public_channel").split(",")
    needs("channels:read")
    if (types.includes("private_channel")) needs("groups:read")
    const channels = world.channels
      .filter((one) => one.member)
      .filter((one) => types.includes(one.private ? "private_channel" : "public_channel"))
      .map((one) => ({
        id: one.id,
        name: one.name,
        is_channel: !one.private,
        is_private: one.private,
        is_ext_shared: one.shared,
        is_archived: false,
      }))
    return paged("channels", channels, params)
  },

  "conversations.history": (world, params, needs) => {
    const channel = world.channels.find((one) => one.id === params.channel)
    if (channel === undefined || (channel.private && !channel.member)) {
      return refused("channel_not_found")
    }
    needs(historyScopeOf(channel))
    const oldest = params.oldest ?? "0"
    const messages = world.messages
      .filter((one) => one.channel === channel.id && one.thread === null && one.ts > oldest)
      .toSorted((a, b) => b.ts.localeCompare(a.ts))
      .map((one) => messageOf(world, one))
    return paged("messages", messages, params)
  },

  "conversations.replies": (world, params, needs) => {
    const channel = world.channels.find((one) => one.id === params.channel)
    if (channel === undefined || (channel.private && !channel.member)) {
      return refused("channel_not_found")
    }
    needs(historyScopeOf(channel))
    const thread = world.messages
      .filter((one) => one.channel === channel.id)
      .filter((one) => one.ts === params.ts || one.thread === params.ts)
      .toSorted((a, b) => a.ts.localeCompare(b.ts))
    if (thread[0]?.ts !== params.ts) return refused("thread_not_found")
    // As Slack does, the message the thread starts from is always there.
    const oldest = params.oldest ?? "0"
    const messages = thread.filter((one) => one.thread === null || one.ts > oldest)
    return paged(
      "messages",
      messages.map((one) => messageOf(world, one)),
      params,
    )
  },

  // Checked here; the message itself is written by who serves it, from what `ok` says.
  [POST]: (world, params, needs) => {
    needs("chat:write")
    const channel = world.channels.find((one) => one.id === params.channel)
    if (channel === undefined || (channel.private && !channel.member)) {
      return refused("channel_not_found")
    }
    if (!channel.member) return refused("not_in_channel")
    return (params.text ?? "").trim() === "" ? refused("no_text") : { ok: true }
  },

  "users.info": (world, params, needs) => {
    needs("users:read")
    const user = world.users.find((one) => one.id === params.user)
    return user === undefined
      ? refused("user_not_found")
      : {
          ok: true,
          user: {
            id: user.id,
            name: user.handle,
            real_name: user.name,
            profile: { display_name: user.name },
          },
        }
  },
}

/** The one method that asks for the address of a live connection, with the app's own token. */
export const OPEN = "apps.connections.open"

/** Its answer: `address`, for the app's token alone. */
export const openAnswer = (
  world: FakeSlack,
  authorization: string | null,
  address: string,
): Answer => {
  if (authorization === `Bearer ${FAKE_USER_TOKEN}`) return refused("not_allowed_token_type")
  if (authorization !== `Bearer ${FAKE_APP_TOKEN}`) return refused("invalid_auth")
  return world.revoked ? refused("token_revoked") : { ok: true, url: address }
}

/**
 * The answer of one call: an HTTP 200 whatever it says, as Slack's, with the token's scopes in
 * `X-OAuth-Scopes` once the token is taken.
 */
export const answer = (
  world: FakeSlack,
  { method, authorization, params }: FakeCall,
): { readonly body: Answer; readonly headers: Readonly<Record<string, string>> } => {
  if (authorization !== `Bearer ${FAKE_USER_TOKEN}`) {
    return { body: refused(authorization === null ? "not_authed" : "invalid_auth"), headers: {} }
  }
  if (world.revoked) return { body: refused("token_revoked"), headers: {} }
  const headers = { "x-oauth-scopes": world.scopes.join(",") }
  const run = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined
  if (run === undefined) return { body: refused("unknown_method"), headers }
  const lacking: Array<string> = []
  const body = run(world, params, (scope) => {
    if (!world.scopes.includes(scope)) lacking.push(scope)
  })
  return lacking.length === 0
    ? { body, headers }
    : {
        body: refused("missing_scope", {
          needed: lacking.join(","),
          provided: world.scopes.join(","),
        }),
        headers,
      }
}
