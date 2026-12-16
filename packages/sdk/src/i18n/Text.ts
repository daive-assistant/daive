import { Schema } from "effect"

/**
 * A parameter of a message: a name or a number, or itself a sentence (`Text`), such as the reason
 * inside "Could not read: {reason}".
 */
export type TextParam = string | number | Text

/** The parameters of a message, by name. */
export type TextParams = { readonly [name: string]: TextParam }

/**
 * A message of a catalog. `key` is `<namespace>.<message>`, where the namespace is `core…` or a
 * plugin id (`core.launch.workspaceUnavailable`, `gitlab.stage.ready.rule`). A plugin only emits
 * keys of its own namespace, plus `core.*`.
 */
export interface TextKey {
  readonly key: string
  readonly params?: TextParams
}

/**
 * Text written by a person, in their own language, or that comes from outside (an agent's name, a
 * reference, an error message once scrubbed). It is shown as is, never translated.
 */
export interface TextLiteral {
  readonly literal: string
}

/**
 * A sentence for a person, rendered in the reader's language by the web. Plain JSON with no `_tag`,
 * so that a script, an agent document or a hand-edited file can write one.
 */
export type Text = TextKey | TextLiteral

export const TextParam: Schema.Codec<TextParam> = Schema.Union([
  Schema.String,
  Schema.Number,
  Schema.suspend((): Schema.Codec<Text> => Text),
])

export const TextKey = Schema.Struct({
  key: Schema.String,
  params: Schema.optionalKey(Schema.Record(Schema.String, TextParam)),
})

export const TextLiteral = Schema.Struct({ literal: Schema.String })

/** The schema of a Text: its type is `Text` and it encodes to the same JSON (`Text.types.test.ts`). */
export const Text = Schema.Union([TextKey, TextLiteral])

/**
 * A Text of any key, with no check of the key or of its parameters: for keys built from data, such
 * as issue codes. Code that knows its catalog uses `catalog.text(key, params)`.
 */
export const t = (key: string, params?: TextParams): Text =>
  params === undefined ? { key } : { key, params }

/** A Text shown as is, in every language: a name, a reference, an outside message once scrubbed. */
export const literal = (value: string): Text => ({ literal: value })

export const isLiteral = (text: Text): text is TextLiteral => "literal" in text

export const isTextKey = (text: Text): text is TextKey => "key" in text
