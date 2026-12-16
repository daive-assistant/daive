import type { Formatters } from "./Formatters.ts"
import type { Language } from "./Language.ts"
import type { Text, TextParam, TextParams } from "./Text.ts"

/**
 * A message function: its parameters are declared on the message, and it receives the formatters
 * of the reader's language. A parameter declared `string` receives the rendered sentence when the
 * caller gave a nested `Text`.
 *
 * Annotate every parameter of a function, the formatters included
 * (`(p: { n: number }, f: Formatters) => ...`): the catalog's types are inferred from them.
 *
 * `never` makes every function with one declared parameter a message: no `any` is needed.
 */
export type MessageFunction = (params: never, f: Formatters) => string

/** A message: a fixed sentence, or a function of its parameters for agreement and plurals. */
export type Message = string | MessageFunction

export type Messages = { readonly [key: string]: Message }

/** The parameters a message function declares. */
export type ParamsOf<M> = M extends (params: infer P, f: Formatters) => string ? P : never

/**
 * What a caller gives for a message's parameters: a parameter declared `string` also takes a `Text`,
 * rendered in the reader's language before the message sees it. A parameter of any other type than
 * a string or a number cannot cross the wire, so it cannot be given.
 */
export type TextArgs<P> = {
  readonly [K in keyof P]: P[K] extends string | number | undefined
    ? string extends P[K]
      ? P[K] | Text
      : P[K]
    : never
}

/** The arguments after the key: none for a fixed sentence, the parameters for a function. */
export type ArgsOf<M> = M extends string ? [] : [params: TextArgs<ParamsOf<M>>]

/** A catalog as the registry and the checks read it, whatever its messages. */
export interface AnyCatalog {
  readonly namespace: string
  readonly messages: { readonly [L in Language]: Messages }
}

/** The messages of one namespace, in English (the only language today). */
export interface Catalog<NS extends string = string, M extends Messages = Messages>
  extends AnyCatalog {
  readonly namespace: NS
  readonly messages: { readonly en: M }
  /** A Text of `<namespace>.<key>`; its parameters are checked against the English message. */
  readonly text: <K extends keyof M & string>(key: K, ...params: ArgsOf<M[K]>) => Text
}

/**
 * Declares the catalog of a namespace. English is the reference language: the catalog keeps one
 * entry per language so that another one can be added later.
 *
 * ```ts
 * export const SessionsMessages = defineMessages("core.sessions", {
 *   en: {
 *     unknown: (p: { id: string }) => `Daive does not hold the session ${p.id}.`,
 *     open: (p: { n: number }, f: Formatters) =>
 *       f.plural(p.n, { one: "1 open session", other: `${p.n} open sessions` }),
 *   },
 * })
 * SessionsMessages.text("unknown", { id })
 * ```
 */
export const defineMessages = <const NS extends string, const M extends Messages>(
  namespace: NS,
  messages: { readonly en: M },
): Catalog<NS, M> => ({
  namespace,
  messages,
  text: (key, ...args) => {
    const params = args[0] as TextParams | undefined
    return params === undefined
      ? { key: `${namespace}.${key}` }
      : { key: `${namespace}.${key}`, params }
  },
})

/** The message of a key of a catalog in a language, or `undefined` when the catalog lacks it (English is the only language). */
export const messageOf = (
  catalog: AnyCatalog,
  key: string,
  language: Language,
): Message | undefined => {
  return Object.hasOwn(catalog.messages[language], key)
    ? catalog.messages[language][key]
    : undefined
}

/**
 * Renders a message with its parameters: nested `Text` parameters are rendered by `renderText`
 * first. May throw when a message function does.
 */
export const renderMessage = (
  message: Message,
  params: TextParams | undefined,
  f: Formatters,
  renderText: (text: Text) => string,
): string => {
  if (typeof message === "string") return message
  const rendered: Record<string, string | number> = {}
  for (const [name, value] of Object.entries(params ?? {}))
    rendered[name] = renderParam(value, renderText)
  // A message function declares its own parameters; the wire gives strings and numbers by name.
  const call = message as (
    params: Readonly<Record<string, string | number>>,
    f: Formatters,
  ) => string
  return call(rendered, f)
}

const renderParam = (value: TextParam, renderText: (text: Text) => string): string | number =>
  typeof value === "object" ? renderText(value) : value
