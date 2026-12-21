import { connect } from "node:net"
import { Effect, Layer } from "effect"
import { PortProbe } from "../ports/PortProbe.ts"

/** A port that has not answered within this is taken as silent. */
const WAIT_MS = 150
/** Where a server of a worktree listens: this machine only. */
const HOSTS = ["127.0.0.1", "::1"] as const

/** Whether something accepts a connection on `port` of `host` within `WAIT_MS`. */
const answersOn = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host, port })
    const done = (answers: boolean) => {
      clearTimeout(timer)
      socket.removeAllListeners()
      socket.destroy()
      resolve(answers)
    }
    const timer = setTimeout(() => done(false), WAIT_MS)
    socket.once("connect", () => done(true))
    socket.once("error", () => done(false))
  })

/** Asks each port of `127.0.0.1` and `::1` with a connection it closes at once: nothing is sent. */
export const NodePortProbe = {
  layer: Layer.succeed(
    PortProbe,
    PortProbe.of({
      answering: Effect.fn("workspaces.PortProbe.answering")((ports: ReadonlyArray<number>) =>
        Effect.map(
          Effect.forEach(
            ports,
            (port) =>
              Effect.map(
                Effect.promise(() => Promise.all(HOSTS.map((host) => answersOn(host, port)))),
                (answers) => (answers.some(Boolean) ? [port] : []),
              ),
            { concurrency: "unbounded" },
          ),
          (found) => found.flat(),
        ),
      ),
    }),
  ),
} as const
