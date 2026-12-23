/** What the page logged, as Claude reads it. Pure. Never a request's headers or body. */

import { Option, Schema } from "effect"
import { shownUrl } from "../../shared/index.ts"

const Console = Schema.Struct({
  messages: Schema.Array(
    Schema.Struct({ type: Schema.optionalKey(Schema.String), text: Schema.String }),
  ),
})
const Errors = Schema.Struct({
  errors: Schema.Array(Schema.Struct({ text: Schema.String })),
})
const Network = Schema.Struct({
  requests: Schema.Array(
    Schema.Struct({
      method: Schema.String,
      url: Schema.String,
      status: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    }),
  ),
})

/** The last lines of each, which is what a person reading a console looks at. */
const KEPT = 50

const read = <A, I>(schema: Schema.Codec<A, I>, value: unknown): A | null =>
  Option.getOrNull(Schema.decodeUnknownOption(schema)(value))

export const logOf = (consoleReply: unknown, errors: unknown, network: unknown): string => {
  const said = (read(Console, consoleReply)?.messages ?? []).map(
    (line) => `${line.type ?? "log"}: ${line.text}`,
  )
  const thrown = (read(Errors, errors)?.errors ?? []).map((line) => `error: ${line.text}`)
  const failed = (read(Network, network)?.requests ?? [])
    .filter((request) => (request.status ?? 0) >= 400)
    .map((request) => `${request.method} ${shownUrl(request.url)} → ${request.status}`)
  const section = (title: string, lines: ReadonlyArray<string>) =>
    `${title}\n${lines.length === 0 ? "(nothing)" : lines.slice(-KEPT).join("\n")}`
  return [
    section("Console", said),
    section("Errors", thrown),
    section("Failed requests", failed),
  ].join("\n\n")
}
