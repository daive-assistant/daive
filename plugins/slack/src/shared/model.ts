import { Schema } from "effect"

/** A Slack workspace, as Slack names it; its address is where a link to a message starts. */
export const Space = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  url: Schema.String,
})
export type Space = typeof Space.Type

/** Someone in the workspace: never an email. */
export const Person = Schema.Struct({ id: Schema.String, name: Schema.String })
export type Person = typeof Person.Type

/** A row of the kind `channel`: a channel I am in. */
export const ChannelRow = Schema.Struct({
  name: Schema.String,
  private: Schema.Boolean,
  /** Shared with another organization: what is written there comes from outside. */
  shared: Schema.Boolean,
  followed: Schema.Boolean,
  /** The `ts` of its last message heard; `null` before one is. */
  lastTs: Schema.NullOr(Schema.String),
})
export type ChannelRow = typeof ChannelRow.Type

/** The cursor's one row: where I am, who I am there, and until when Slack was heard. */
export const CursorRow = Schema.Struct({
  space: Space,
  me: Person,
  /** What the token may do, as Slack said it last. */
  scopes: Schema.Array(Schema.String),
  /** Until when the messages were heard, epoch ms; `null` before the first one. */
  heardAt: Schema.NullOr(Schema.Number),
})
export type CursorRow = typeof CursorRow.Type

/** Whether Slack is connected, and as whom: tokens by whether they are there, never by a value. */
export const SlackState = Schema.Struct({
  /** The address both tokens are sent to, which the vault asks me to accept. */
  url: Schema.String,
  /** Whether each token is set; `true` too while the vault is locked, when nobody knows. */
  userToken: Schema.Boolean,
  appToken: Schema.Boolean,
  /** Where and who I am, once Slack said it; `null` before, and without the user token. */
  who: Schema.NullOr(Schema.Struct({ space: Space, me: Person })),
  /** What the token may do; none before Slack said it. */
  scopes: Schema.Array(Schema.String),
  /** The scopes the app needs and does not have. */
  missing: Schema.Array(Schema.String),
})
export type SlackState = typeof SlackState.Type
