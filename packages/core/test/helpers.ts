import { isTextKey, type Text } from "@daive/sdk/contracts"
import { Effect, Option, Stream } from "effect"

/** The key of a `Text`, `null` for a literal: tests never assert on a sentence. */
export const keyOf = (text: Text | null | undefined): string | null =>
  text !== null && text !== undefined && isTextKey(text) ? text.key : null

/** The first value of `stream` that `when` accepts. */
export const first = <A, E, R>(
  stream: Stream.Stream<A, E, R>,
  when: (value: A) => boolean = () => true,
): Effect.Effect<A, E, R> =>
  stream.pipe(Stream.filter(when), Stream.runHead, Effect.map(Option.getOrThrow))
