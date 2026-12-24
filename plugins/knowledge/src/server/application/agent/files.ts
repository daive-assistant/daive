import { SessionTurn, TargetRef } from "@daive/sdk/contracts"
import type { FileSpec, JsonFile, PluginFiles } from "@daive/sdk/server"
import { Effect, Schema } from "effect"
import { Feeding, InboxItem, Suggestion } from "../../../shared/index.ts"

/**
 * What the agent's side keeps on this machine, in the plugin's data (never in git), for the person
 * alone to read (`0600`): what waits to be read, how the base is fed, what the agent suggests.
 */

const MODE = 0o600

/**
 * The file `name`, opened at its first use, not at start, so that a sandbox's seed can write it
 * before. One a newer Daive wrote reads as empty, and is left as it is.
 */
export const openedLate = <A, I>(
  files: PluginFiles["Service"],
  name: string,
  spec: FileSpec<A, I>,
): Effect.Effect<Pick<JsonFile<A>, "read" | "write">> =>
  Effect.map(
    Effect.cached(
      files
        .file(name, spec)
        .pipe(
          Effect.catch(({ path }) =>
            Effect.as(
              Effect.logWarning(`${path} was written by a newer Daive: it is left as it is`),
              { read: Effect.succeed(spec.empty), write: () => Effect.void },
            ),
          ),
        ),
    ),
    (opened) => ({
      read: Effect.flatMap(opened, (file) => file.read),
      write: (value) => Effect.flatMap(opened, (file) => file.write(value)),
    }),
  )

/**
 * How far a session was read: how many of its messages, when it had last moved, and what the last
 * ones said (`markOf`), which finds the place again in a conversation Claude Code made shorter.
 */
const Taken = Schema.Struct({ turns: Schema.Number, at: Schema.Number, mark: Schema.String })

/** An item, and what it takes to read it. */
export const WaitingItem = Schema.Struct({
  ...InboxItem.fields,
  of: Schema.TaggedUnion({
    /** What was said is in a file of its own (`saidFile`): it outlives the session. */
    Session: {
      session: Schema.String,
      workspace: Schema.NullOr(Schema.String),
      cwd: Schema.String,
    },
    Target: { ref: TargetRef },
    Note: {
      text: Schema.String,
      about: Schema.Array(Schema.String),
      session: Schema.String,
    },
  }),
})
export type WaitingItem = typeof WaitingItem.Type

export const InboxState = Schema.Struct({
  version: Schema.Literal(1),
  /** When it began to look, once there was an ontology: what was there before is not news. */
  since: Schema.NullOr(Schema.Number),
  /** The oldest first. */
  items: Schema.Array(WaitingItem),
  /** The sessions already given, by id. */
  taken: Schema.Record(Schema.String, Taken),
  /** The ids of the targets last seen published, by kind: one that is no more was closed. */
  published: Schema.Record(Schema.String, Schema.Array(Schema.String)),
})
export type InboxState = typeof InboxState.Type

export const INBOX_FILE = "inbox.json"
export const INBOX_SPEC: FileSpec<InboxState, typeof InboxState.Encoded> = {
  schema: InboxState,
  version: 1,
  empty: { version: 1, since: null, items: [], taken: {}, published: {} },
  mode: MODE,
}

const SuggestionsState = Schema.Struct({
  version: Schema.Literal(1),
  suggestions: Schema.Array(Suggestion),
})
export const SUGGESTIONS_FILE = "suggestions.json"
export const SUGGESTIONS_SPEC: FileSpec<
  typeof SuggestionsState.Type,
  typeof SuggestionsState.Encoded
> = { schema: SuggestionsState, version: 1, empty: { version: 1, suggestions: [] }, mode: MODE }

const FeedingState = Schema.Struct({
  version: Schema.Literal(1),
  feeding: Schema.NullOr(Feeding),
})
export const FEEDING_FILE = "feeding.json"
export const FEEDING_SPEC: FileSpec<typeof FeedingState.Type, typeof FeedingState.Encoded> = {
  schema: FeedingState,
  version: 1,
  empty: { version: 1, feeding: null },
  mode: MODE,
}

/** What was said in a session, until it is read: the messages that are new, scrubbed. */
const Said = Schema.Struct({
  version: Schema.Literal(1),
  turns: Schema.Array(SessionTurn),
  /** How many of them the agent was given; absent: none yet. */
  read: Schema.optionalKey(Schema.Number),
})
export const saidFile = (session: string): string => `said/${session}.json`
export const SAID_SPEC: FileSpec<typeof Said.Type, typeof Said.Encoded> = {
  schema: Said,
  version: 1,
  empty: { version: 1, turns: [] },
  mode: MODE,
}
