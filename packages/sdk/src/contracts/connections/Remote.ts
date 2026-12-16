import { Schema } from "effect"
import { Text } from "../values/Text.ts"

/**
 * Why talking to an outside service failed, as a plugin's page tells it apart: not connected yet,
 * the thing missing (or out of my account's sight), the service unreachable, my secret refused, or
 * anything else.
 */
export const RemoteFailure = Schema.Literals([
  "notConfigured",
  "missing",
  "unreachable",
  "refused",
  "failed",
])
export type RemoteFailure = typeof RemoteFailure.Type

/**
 * A failed read or write of an outside service, as a plugin's RPCs send it: a sentence, and its
 * reason. Never the request, its address or its headers.
 */
export class RemoteFailed extends Schema.TaggedError<RemoteFailed>()("RemoteFailed", {
  message: Text,
  reason: RemoteFailure,
}) {}
