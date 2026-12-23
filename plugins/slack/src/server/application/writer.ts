import type { Text } from "@daive/sdk/contracts"
import {
  type Connection,
  type DataSourceHandle,
  PluginSettings,
  type RemoteError,
} from "@daive/sdk/server"
import { Data, Effect, Fiber, type Scope, Semaphore } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { SlackPlugin, THREAD, threadIdOf, tsOfThreadId } from "../../shared/index.ts"
import type { SlackConnection, SlackWeb } from "../adapters/web.ts"
import { PostedAnswer } from "../domain/answers.ts"
import { MISSING_SCOPE } from "../domain/errors.ts"
import type { Place } from "../domain/feed.ts"
import { inertOf, withoutUnseen } from "../domain/inert.ts"
import { saidIn } from "../domain/message.ts"
import { plainOf } from "../domain/plain.ts"
import { channelIn, messagesIn } from "../domain/threads.ts"
import { REPLY_MAX, requestOf } from "../domain/writes.ts"
import type { SlackFeed } from "./feed.ts"
import { unreadTextOf } from "./history.ts"
import type { Live } from "./live.ts"
import type { ReadThread } from "./opened.ts"

/**
 * The one door through which Daive writes to Slack: a reply, in a thread of a channel I am in. For
 * each thread, under a lock of its own:
 *
 * 1. writing is allowed (`allowWrites`), and Slack is connected;
 * 2. the thread is read: it is there, and what I already wrote in it is known;
 * 3. Slack says whose the token is, now: the account Daive shows, and the one the reply was shown to
 *    leave as, else nothing leaves;
 * 4. whoever asks says it may still leave (`ready`), and writing is still allowed;
 * 5. the reply is sent, once, marked as Daive's own;
 * 6. no answer: the thread is read again. The reply is there, it left; else nobody knows, and it is
 *    said so, with what I may have written there meanwhile. It is never sent again.
 *
 * It goes on to its end once begun, even when who asked for it is gone: what left is known.
 */

/** A reply that did not leave, or whose end is not known: in my words, and in English for a model. */
export class WriteFailed extends Data.TaggedError("WriteFailed")<{
  readonly message: Text
  readonly reason: string
  readonly outcome: "refused" | "unknown"
}> {}

/** Who writes, and in which workspace. */
export type Account = Pick<Place, "space" | "me">

export interface Reply {
  /** The thread it goes in: `<channel>:<ts>` of its first message. */
  readonly thread: string
  /** Its text, which leaves as it reads. */
  readonly body: string
  /** The account it was shown to leave as, when a card named it before now. */
  readonly as?: Account | undefined
  /** What must still hold just before it leaves. */
  readonly ready?: Effect.Effect<void, WriteFailed>
  /** What to do once it left, before anything else leaves in the thread. */
  readonly left?: Effect.Effect<void>
}

export interface Writer {
  /** Writing is on, now: read again each time, the setting may change while a card waits. */
  readonly allowed: Effect.Effect<boolean>
  /** Sends the reply: the message it is in Slack, `<channel>:<ts>`. */
  readonly reply: (reply: Reply) => Effect.Effect<string, WriteFailed>
}

/** Why a reply did not leave: nothing was sent. */
export const refusal = (message: Text, reason: string): WriteFailed =>
  new WriteFailed({
    message,
    reason: `${reason} Nothing was sent. Do not retry.`,
    outcome: "refused",
  })

/** What a reply must be before anything is asked of Slack. */
export const checkBody = (body: string): Effect.Effect<void, WriteFailed> =>
  body.trim() === ""
    ? Effect.fail(refusal(M.text("write.empty"), "The reply is empty."))
    : inertOf(body).length > REPLY_MAX
      ? Effect.fail(
          refusal(
            M.text("write.tooLong", { max: REPLY_MAX }),
            `The reply is longer than ${REPLY_MAX} characters.`,
          ),
        )
      : withoutUnseen(body) !== body
        ? Effect.fail(
            refusal(
              M.text("write.unseen"),
              "The reply holds characters nobody can see (controls, marks of direction, zero-width characters or tags): write it without them.",
            ),
          )
        : Effect.void

/**
 * Whether Slack may have taken a reply it did not answer: nothing, a failure on its side, or the
 * vault, which sends it, saying that it left before it was cut.
 */
export const isUnanswered = (error: RemoteError): boolean =>
  error.reason === "unreachable" ||
  (error.reason === "secret" && error.refusal?.left === true) ||
  error.reason === "unexpected" ||
  (error.reason === "failed" && (error.status === null || error.status >= 500))

export const makeWriter = (parts: {
  readonly web: SlackWeb
  readonly connection: Connection<SlackConnection>
  readonly feed: SlackFeed
  readonly read: ReadThread
  readonly live: {
    readonly source: Pick<DataSourceHandle<never>, "writing">
    readonly wrote: Live["wrote"]
  }
}): Effect.Effect<Writer, never, PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const { web, connection, feed, read, live } = parts
    const settings = yield* PluginSettings
    const scope = yield* Effect.scope
    const locks = new Map<string, Semaphore.Semaphore>()

    const allowed = Effect.map(
      settings.read(SlackPlugin.settings),
      ({ allowWrites }) => allowWrites,
    )

    /** Under the lock of `id`: one reply at a time in a thread. */
    const locked = <A, E>(id: string, effect: Effect.Effect<A, E>) =>
      Effect.gen(function* () {
        const lock = locks.get(id) ?? (yield* Semaphore.make(1))
        locks.set(id, lock)
        return yield* lock.withPermit(effect)
      })

    /** What must hold before anything is read or sent. */
    const gate = Effect.gen(function* () {
      if (!(yield* allowed)) {
        return yield* refusal(
          M.text("write.off"),
          "Daive may not post to Slack: the person did not allow it in the Slack settings.",
        )
      }
      return yield* connection.current.pipe(
        Effect.mapError(({ message }) => refusal(message, "Slack is not connected in Daive.")),
      )
    })

    /** Why Slack did not take a reply it answered. */
    const refusalOf = (error: RemoteError): WriteFailed => {
      const reason = `Slack did not take the reply (${error.code ?? error.reason}).`
      if (error.code === MISSING_SCOPE) {
        return refusal(M.text("scope.missing", { scope: "chat:write" }), reason)
      }
      switch (error.reason) {
        case "missing":
          return refusal(M.text("thread.unseen"), reason)
        case "refused":
        case "limited":
        case "secret":
          return refusal(connection.failedOf(error).message, reason)
        default:
          return refusal(M.text("write.refused"), reason)
      }
    }

    /**
     * The token is still that of each of `accounts`: what Daive knows of who I am is as old as its
     * last whole read of Slack, and a token may be changed at any time.
     */
    const checkAccount = (slack: SlackConnection, accounts: ReadonlyArray<Account>) =>
      Effect.gen(function* () {
        const { space, me } = yield* web
          .identity(slack)
          .pipe(
            Effect.mapError((error) =>
              refusal(
                connection.failedOf(error).message,
                `Slack did not say whose account this is (${error.code ?? error.reason}).`,
              ),
            ),
          )
        const other = accounts.find((one) => one.space.id !== space.id || one.me.id !== me.id)
        if (other === undefined) return
        yield* refusal(
          M.text("write.otherAccount", { name: other.me.name }),
          "The Slack token is no longer that of the account the reply was to leave as.",
        )
      })

    const send = ({ thread, body, as, ready, left }: Reply) =>
      Effect.gen(function* () {
        yield* checkBody(body)
        const channel = channelIn(thread)
        const first = yield* gate
        const { place } = yield* feed.now
        const where = channel === null ? undefined : place?.channels.get(channel)
        const unseen = refusal(
          M.text("thread.unseen"),
          "Slack does not show this thread to the person, or it is not in a channel.",
        )
        if (channel === null || !place || where === undefined) return yield* unseen
        const before = yield* read(first, thread).pipe(
          Effect.mapError((error) =>
            refusal(
              unreadTextOf(connection, error, where.private),
              `The thread could not be read before replying (${error.code ?? error.reason}).`,
            ),
          ),
        )
        if (before.messages.length === 0) return yield* unseen
        const { id } = before
        const ts = tsOfThreadId(id)
        const parent = before.messages.find((one) => one.id === id)?.from ?? null

        /** It left, as the message `sent` of Slack: heard at once, then told. */
        const wasSent = (sent: Readonly<Record<string, unknown>> & { readonly ts: string }) =>
          Effect.gen(function* () {
            yield* left ?? Effect.void
            const said = saidIn({
              user: place.me.id,
              text: inertOf(body),
              parent_user_id: parent,
              ...sent,
              type: "message",
              channel,
              thread_ts: ts,
            })
            if (said?._tag === "Written") yield* live.wrote(said)
            return threadIdOf(channel, sent.ts)
          })

        yield* checkAccount(yield* gate, as === undefined ? [place] : [place, as])
        yield* ready ?? Effect.void
        const slack = yield* gate
        const sent = yield* Effect.result(
          live.source.writing(
            THREAD,
            id,
            web.sendOnce(slack, requestOf({ channel, thread: ts, text: body }), PostedAnswer),
          ),
        )
        if (sent._tag === "Success") {
          return yield* wasSent({ ...sent.success.message, ts: sent.success.ts })
        }
        if (!isUnanswered(sent.failure)) return yield* refusalOf(sent.failure)
        // Slack may have it. Read again, never send again.
        const after = yield* Effect.result(read(slack, id))
        const known = new Set(before.messages.map((one) => one.id))
        // The live connection may have said it too.
        const now = messagesIn(yield* feed.now, id, after._tag === "Success" ? after.success : null)
        const mine = now.filter((one) => one.mine && !known.has(one.id))
        const found = mine.find((one) => plainOf(one.text, new Map()).trim() === body.trim())
        if (found !== undefined) return yield* wasSent({ ts: found.ts, text: found.text })
        return yield* new WriteFailed({
          message: M.text(
            // Slack rewrites some texts as it keeps them (an emoji, an address): it may be this one.
            mine.length > 0
              ? "write.meanwhile"
              : after._tag === "Success"
                ? "write.unknown"
                : "write.unread",
          ),
          reason: `Slack did not answer: the reply may have left${mine.length > 0 ? ", and a message of the person that reads otherwise is in the thread since" : ""}. Read the thread before calling again. Do not retry.`,
          outcome: "unknown",
        })
      })

    return {
      allowed,
      reply: Effect.fn("slack.Writer.reply")(function* (reply: Reply) {
        // Who asked may leave before Slack answers: what left is known all the same.
        const sending = yield* Effect.forkIn(locked(reply.thread, send(reply)), scope)
        return yield* Fiber.join(sending)
      }),
    } satisfies Writer
  })
