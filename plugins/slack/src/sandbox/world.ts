import { Schema } from "effect"
import { scopesOf } from "../shared/manifest.ts"

/**
 * The fake Slack's world, kept by the sandbox in its home (`FakeStore`): the workspace Acme, where I
 * am Ada, five channels (`#ops-secret` is private, `#acme-globex` shared with another organization,
 * and I am not in `#random`), three people, and what they wrote.
 */

/** The made-up tokens the seed saves, and the ones the fake accepts. */
export const FAKE_USER_TOKEN = "fake-user-token"
export const FAKE_APP_TOKEN = "fake-app-token"

/** The key of the world in the fake's store, and of the requests it was asked. */
export const WORLD_KEY = "world"
export const ASKED_KEY = "asked"

export const ME = "U0ADA"

export const FakeChannel = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  private: Schema.Boolean,
  /** Shared with another organization. */
  shared: Schema.Boolean,
  /** I am in it. */
  member: Schema.Boolean,
})
export type FakeChannel = typeof FakeChannel.Type

export const FakeMessage = Schema.Struct({
  channel: Schema.String,
  /** When, as Slack writes it: `1766484000.000100`, its id in the channel. */
  ts: Schema.String,
  user: Schema.String,
  text: Schema.String,
  /** The `ts` of the message its thread starts from; `null` outside of a thread. */
  thread: Schema.NullOr(Schema.String),
})
export type FakeMessage = typeof FakeMessage.Type

export const FakeSlack = Schema.Struct({
  space: Schema.Struct({ id: Schema.String, name: Schema.String, url: Schema.String }),
  me: Schema.String,
  users: Schema.Array(
    Schema.Struct({ id: Schema.String, handle: Schema.String, name: Schema.String }),
  ),
  channels: Schema.Array(FakeChannel),
  messages: Schema.Array(FakeMessage),
  /** What the app was installed with. */
  scopes: Schema.Array(Schema.String),
  /** Slack revoked the token. */
  revoked: Schema.Boolean,
  /** The connections of the same app that are not this Daive's. */
  others: Schema.Int,
  /**
   * What is posted gets no answer (a 503): `lost`, Slack does not take it either; `kept`, it does,
   * and does not say it on the live connection.
   */
  unanswered: Schema.optionalKey(Schema.Literals(["lost", "kept"])),
})
export type FakeSlack = typeof FakeSlack.Type

/** How many times each method was asked: what the tests count. */
export const Asked = Schema.Record(Schema.String, Schema.Number)
export type Asked = typeof Asked.Type

/** The `ts` of a message written at `at` (epoch ms), the `n`th of its millisecond. */
export const tsOf = (at: number, n = 1): string =>
  `${Math.floor(at / 1000)}.${String(Math.floor(at % 1000) * 1000 + n * 100).padStart(6, "0")}`

const MINUTE = 60_000

/**
 * A thread of #incidents of long ago, the same in every world: what a scripted Claude proposes a
 * reply to, since it knows no other by its id.
 */
export const EXPORT_THREAD = { channel: "C0INCIDENTS", ts: "1735034400.000100" }

export const initialWorld = (now: number): FakeSlack => {
  const ago = (minutes: number) => tsOf(now - minutes * MINUTE)
  const channel = (id: string, name: string, more: Partial<FakeChannel> = {}): FakeChannel => ({
    id,
    name,
    private: false,
    shared: false,
    member: true,
    ...more,
  })
  const wrote = (
    channel: string,
    ts: string,
    user: string,
    text: string,
    thread: string | null = null,
  ): FakeMessage => ({ channel, ts, user, text, thread })
  const outage = ago(27)
  return {
    space: { id: "T0ACME", name: "Acme", url: "https://acme.slack.com/" },
    me: ME,
    users: [
      { id: ME, handle: "ada", name: "Ada Lovelace" },
      { id: "U0ANA", handle: "ana", name: "Ana Diaz" },
      { id: "U0LEO", handle: "leo", name: "Léo Martin" },
    ],
    channels: [
      channel("C0INCIDENTS", "incidents"),
      channel("C0BACKEND", "backend"),
      channel("G0OPS", "ops-secret", { private: true }),
      channel("C0GLOBEX", "acme-globex", { shared: true }),
      channel("C0RANDOM", "random", { member: false }),
    ],
    messages: [
      wrote(
        EXPORT_THREAD.channel,
        EXPORT_THREAD.ts,
        "U0ANA",
        "Two exports ran at once last night, the totals were doubled.",
      ),
      wrote("C0INCIDENTS", outage, "U0LEO", "Checkout errors since 13:40, I am looking."),
      wrote("C0INCIDENTS", ago(25), "U0ANA", "Is it the export job?", outage),
      wrote("C0INCIDENTS", ago(2), "U0LEO", "Rolled back, watching.", outage),
      wrote("C0BACKEND", ago(40), ME, "The export job takes a lock now."),
      wrote("C0BACKEND", ago(12), "U0LEO", "I saw two rows yesterday."),
      wrote("G0OPS", ago(90), "U0ANA", "The certificates end next week."),
      wrote("C0GLOBEX", ago(200), "U0ANA", "Hello from both sides."),
      wrote("C0RANDOM", ago(5), "U0LEO", "Lunch?"),
    ],
    scopes: scopesOf({ private: true, direct: false, post: true }),
    revoked: false,
    others: 0,
  }
}

/** The world with a message more, written at `now` after every other, and that message. */
export const withWritten = (
  world: FakeSlack,
  now: number,
  wrote: Omit<FakeMessage, "ts">,
): readonly [FakeMessage, FakeSlack] => {
  const last =
    world.messages
      .map((one) => one.ts)
      .toSorted()
      .at(-1) ?? "0.000000"
  const ts = tsOf(now)
  const after = Number(last.replace(".", "")) + 100
  const message = {
    ...wrote,
    ts: ts > last ? ts : `${Math.floor(after / 1e6)}.${String(after % 1e6).padStart(6, "0")}`,
  }
  return [message, { ...world, messages: [...world.messages, message] }]
}

/** The world without the message written last, and that message. */
export const withoutLast = (world: FakeSlack): readonly [FakeMessage | undefined, FakeSlack] => {
  const last = world.messages.toSorted((a, b) => a.ts.localeCompare(b.ts)).at(-1)
  return [last, { ...world, messages: world.messages.filter((one) => one !== last) }]
}

/** Who names me. */
const NAMES_ME = `<@${ME}>`

/** A thread I wrote in, the last one: its first message. */
export const threadOfMine = (world: FakeSlack): FakeMessage | undefined => {
  const mine = world.messages
    .filter((one) => one.user === world.me)
    .toSorted((a, b) => a.ts.localeCompare(b.ts))
    .at(-1)
  return world.messages.find(
    (one) => one.channel === mine?.channel && one.ts === (mine.thread ?? mine.ts),
  )
}

/**
 * The last message someone wrote to me where I am: it names me, or replies in a thread I wrote in.
 */
export const lastForMe = (world: FakeSlack): FakeMessage | undefined => {
  const wroteIn = (thread: string, channel: string) =>
    world.messages.some(
      (one) =>
        one.channel === channel && one.user === world.me && (one.thread ?? one.ts) === thread,
    )
  return world.messages
    .filter((one) => one.user !== world.me)
    .filter((one) => world.channels.some(({ id, member }) => id === one.channel && member))
    .filter(
      (one) =>
        one.text.includes(NAMES_ME) || (one.thread !== null && wroteIn(one.thread, one.channel)),
    )
    .toSorted((a, b) => a.ts.localeCompare(b.ts))
    .at(-1)
}

/** The emoji of the fake Slack, by the name it writes each under. */
const EMOJI = { "\u{1F44D}": ":+1:", "\u{1F389}": ":tada:" } as const

/** `text` as Slack keeps it: an emoji by its name. */
export const keptText = (text: string): string =>
  Object.entries(EMOJI).reduce((kept, [emoji, name]) => kept.replaceAll(emoji, name), text)

/** The token is now that of `me`, in the same workspace. */
export const tokenOf = (world: FakeSlack, me: string): FakeSlack => ({ ...world, me })

/** What is posted is answered no more, or again. */
export const answering = (
  { unanswered: _, ...world }: FakeSlack,
  how: "lost" | "kept" | "no",
): FakeSlack => (how === "no" ? world : { ...world, unanswered: how })

/** Slack revokes the token. */
export const revoked = (world: FakeSlack): FakeSlack => ({ ...world, revoked: true })

/** The app loses `scope`. */
export const withoutScope = (world: FakeSlack, scope: string): FakeSlack => ({
  ...world,
  scopes: world.scopes.filter((one) => one !== scope),
})

/** I leave every channel. */
export const nowhere = (world: FakeSlack): FakeSlack => ({
  ...world,
  channels: world.channels.map((one) => ({ ...one, member: false })),
})

/** I am in `count` channels, and in none of those before. */
export const inMany = (world: FakeSlack, count: number): FakeSlack => ({
  ...world,
  channels: [
    ...nowhere(world).channels,
    ...Array.from({ length: count }, (_, n) => ({
      id: `C0MANY${n}`,
      name: `many-${n}`,
      private: false,
      shared: false,
      member: true,
    })),
  ],
})
