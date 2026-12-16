import { Schema } from "effect"
import { Issue } from "./Issue.ts"
import { Text } from "./Text.ts"

/**
 * The one wire error of every RPC group: the server says no, in a sentence for the person, with
 * the issues of what was given when there are some (`at` names the field). Tests assert on
 * `message.key`, never on a sentence. A plugin may declare errors of its own: they carry a
 * `message: Text` of the plugin's catalog too, never a sentence, so that the web renders them.
 */
export class Refused extends Schema.TaggedError<Refused>()("Refused", {
  message: Text,
  issues: Schema.optionalKey(Schema.Array(Issue)),
}) {}
