/** What the panel asks: mine, never Claude's. */

import { Refused } from "@daive/sdk/contracts"
import { Sessions } from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import { BrowserMessages } from "../../messages.ts"
import { addressOf, BrowserRpcs } from "../../shared/index.ts"
import { type BrowserFailed, LiveBrowsers } from "./LiveBrowsers.ts"

export const rpcs = BrowserRpcs.toLayer(
  Effect.gen(function* () {
    const browsers = yield* LiveBrowsers
    const sessions = yield* Sessions

    /** A browser belongs to a session I have. */
    const known = (session: string) =>
      sessions.list.pipe(
        Effect.flatMap((rows) =>
          rows.some((row) => row.id === session)
            ? Effect.void
            : new Refused({ message: BrowserMessages.text("refused.session") }),
        ),
      )
    const refused = (error: BrowserFailed) =>
      new Refused({
        message: BrowserMessages.text("refused.browser", { reason: error.message }),
      })

    return {
      WatchBrowser: ({ session }) => browsers.watch(session),
      WatchFrames: ({ session }) =>
        Stream.unwrap(Effect.as(known(session), browsers.frames(session))),
      ReadAsText: ({ session }) =>
        browsers.look(session).pipe(
          Effect.mapError(refused),
          Effect.map((page) => ({ text: page?.text ?? "" })),
        ),
      OpenAddress: ({ session, address }) =>
        Effect.gen(function* () {
          yield* known(session)
          const url = addressOf(address)
          if (url === null) {
            return yield* new Refused({ message: BrowserMessages.text("refused.address") })
          }
          yield* browsers.visit(session, url).pipe(Effect.mapError(refused))
        }),
      StopBrowser: ({ session }) => Effect.andThen(known(session), browsers.stop(session)),
      TakeHand: ({ session }) =>
        Effect.andThen(known(session), browsers.take(session).pipe(Effect.mapError(refused))),
      GiveHand: ({ session }) => Effect.andThen(known(session), browsers.give(session)),
      SendInput: ({ session, inputs }) =>
        Effect.andThen(
          known(session),
          browsers.input(session, inputs).pipe(Effect.mapError(refused)),
        ),
      GoTo: ({ session, to }) =>
        Effect.andThen(known(session), browsers.goTo(session, to).pipe(Effect.mapError(refused))),
      AnswerDialog: ({ session, accept, text }) =>
        Effect.andThen(
          known(session),
          browsers.answer(session, accept, text).pipe(Effect.mapError(refused)),
        ),
    }
  }),
)
