import { Refused } from "@daive/sdk/contracts"
import { Clock, Effect } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { withSent } from "../domain/briefs.ts"
import { channelOfThreadId } from "../domain/threads.ts"
import type { Watches } from "./Watches.ts"
import { refusal, type Writer } from "./writer.ts"

/** What I send in a thread, from a page: my gesture, so no card. */
export interface Replies {
  /**
   * Sends `body` in the thread, any one of a channel I am in: I write where I want, Claude does not.
   * With `proposal`, it is the reply Claude proposed there, which I send once.
   */
  readonly send: (reply: {
    readonly thread: string
    readonly body: string
    readonly proposal?: string
  }) => Effect.Effect<void, Refused>
}

export const makeReplies = (parts: {
  readonly watches: Watches
  readonly writer: Writer
}): Replies => {
  const { watches, writer } = parts

  /** The reply `id` proposed in `thread`, while it is proposed. */
  const proposed = (thread: string, id: string) => {
    const watch = watches.now().watches.get(channelOfThreadId(thread))
    return watch?.replies.find(
      (one) => one.id === id && one.thread === thread && one.state === "proposed",
    )
  }

  return {
    send: ({ thread, body, proposal: id }) =>
      Effect.gen(function* () {
        if (id === undefined) return yield* writer.reply({ thread, body })
        const proposal = proposed(thread, id)
        const done = refusal(M.text("write.done"), "This reply is no longer proposed.")
        if (proposal === undefined) return yield* done
        return yield* writer.reply({
          thread,
          body,
          // I may have sent it from another page, or dismissed it, since.
          ready: Effect.suspend(() =>
            proposed(thread, id) === undefined ? Effect.fail(done) : Effect.void,
          ),
          left: Clock.currentTimeMillis.pipe(
            Effect.flatMap((now) =>
              watches.update(channelOfThreadId(thread), (watch) => withSent(watch, proposal, now)),
            ),
            Effect.asVoid,
            Effect.catch(({ message }) =>
              Effect.logWarning("A reply I sent could not be marked as sent", message),
            ),
          ),
        })
      }).pipe(
        Effect.asVoid,
        Effect.mapError(({ message }) => new Refused({ message })),
      ),
  }
}
