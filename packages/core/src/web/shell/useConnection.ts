import { setNowOffset } from "@daive/sdk/ui"
import { DaiveClient, reconnecting } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Effect, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { useEffect, useState } from "react"
import { showsLost } from "./connection.ts"

/** When the app started listening: until a first beat, the connection is judged from then. */
const LISTENING_SINCE = Date.now()

/**
 * When the web received the server's last beat (its own clock), followed live; each beat also says
 * how far the server's clock is from the browser's (`setNowOffset`).
 */
const heartbeatAtom = DaiveClient.runtime
  .atom(
    reconnecting(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchHeartbeat", undefined).pipe(
            Stream.map(({ at }) => {
              const received = Date.now()
              // The server's clock may run ahead (a sandbox's moved on): every time shown follows it.
              setNowOffset(at - received)
              return received
            }),
          )
        }),
      ),
    ),
  )
  .pipe(Atom.keepAlive)

/** The last beat, kept across a failure: `null` before the first one. */
const lastBeatAtom = Atom.make((get): number | null => {
  const result = get(heartbeatAtom)
  if (AsyncResult.isSuccess(result)) return result.value
  if (AsyncResult.isFailure(result) && result.previousSuccess._tag === "Some") {
    return result.previousSuccess.value.value
  }
  return null
})

/** How the connection stands for the interface. */
export interface ConnectionView {
  /** The connection is lost (the banner says so): nothing sent reaches the server. */
  readonly lost: boolean
  /** When the server's last beat came (the web's clock), `null` before the first one. */
  readonly lastBeat: number | null
}

/** Whether the connection to the server is lost, checked every second. */
export const useConnection = (): ConnectionView => {
  const lastBeat = useAtomValue(lastBeatAtom)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return { lost: showsLost({ lastBeat, since: LISTENING_SINCE, now }), lastBeat }
}
