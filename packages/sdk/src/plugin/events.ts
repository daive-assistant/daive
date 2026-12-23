import {
  CUSTOM_OWNER,
  customEventName,
  type EventDeclaration,
  type FlatScalarType,
  type NoticeKind,
  type NotificationLevel,
  type RecordFieldType,
  type Text,
} from "../contracts/index.ts"

/**
 * What a plugin records and tells, declared once in its handle (`definePlugin(id, { events,
 * notices })`): each event with the fields of its data and, when it tells the person, its notice;
 * the notices told without an event of their own apart. The server's facades (`Journal`, `Events`,
 * `Notifications`) take the references the handle gives, so that a name or a field mistyped is
 * TypeScript's error; the core still checks the data when it is recorded.
 */

/** A field of an event's data (`field.number()`), with the type its value has (`A`). */
export interface FieldDecl<A, Optional extends boolean = boolean> {
  readonly type: RecordFieldType
  /** Whether the data may leave it out (`field.optional`). */
  readonly optional: Optional
  /** The kind of the plugin's store whose row it names (`field.idOf`). */
  readonly idOf?: string
  /** The type of its value, never there at run time. */
  readonly "~value"?: A
}

const scalar = <A>(type: FlatScalarType): FieldDecl<A, false> => ({ type, optional: false })

/** The fields of an event's data, by name: references and states, never text someone wrote. */
export const field = {
  /** One line. */
  string: () => scalar<string>("string"),
  /**
   * The id of a row of the kind `kind` of the plugin's store: a condition on it shows the name of
   * the target of that kind beside it, when there is one.
   */
  idOf: (kind: string): FieldDecl<string, false> => ({ ...scalar<string>("string"), idOf: kind }),
  /** Several lines. */
  text: () => scalar<string>("text"),
  markdown: () => scalar<string>("markdown"),
  /** http(s) only. */
  url: () => scalar<string>("url"),
  branch: () => scalar<string>("branch"),
  path: () => scalar<string>("path"),
  /** ISO-8601. */
  date: () => scalar<string>("date"),
  number: () => scalar<number>("number"),
  boolean: () => scalar<boolean>("boolean"),
  /** One of `values`. */
  choice: <const V extends string>(values: ReadonlyArray<V>) => scalar<V>({ choice: [...values] }),
  /** A list of one scalar field. */
  list: <A>(of: FieldDecl<A, false>): FieldDecl<ReadonlyArray<A>, false> => ({
    type: { list: of.type as FlatScalarType },
    optional: false,
  }),
  /** A field the data may leave out. */
  optional: <A>(of: FieldDecl<A, false>): FieldDecl<A, true> => ({ ...of, optional: true }),
}

/** The fields of an event, by name. */
export type EventFields = Readonly<Record<string, FieldDecl<unknown>>>

type Simplify<T> = { readonly [K in keyof T]: T[K] } & {}

type ValueOf<F> = F extends FieldDecl<infer A> ? A : never

/** The data of an event whose fields are `F`: those `field.optional` makes may be left out. */
export type DataOf<F> = Simplify<
  {
    readonly [K in keyof F as F[K] extends FieldDecl<unknown, true> ? never : K]: ValueOf<F[K]>
  } & {
    readonly [K in keyof F as F[K] extends FieldDecl<unknown, true> ? K : never]?: ValueOf<F[K]>
  }
>

/** How a notice is declared: its level, its name and its line in Settings › Notifications. */
export interface NoticeOptions {
  readonly level: NotificationLevel
  readonly label: Text
  readonly help: Text
  /** `false`: off until the person turns it on. */
  readonly defaultOn?: boolean
}

/** The notice of an event. */
export interface EventNoticeOptions extends NoticeOptions {
  /** Its name, when another event of the plugin has the same one (`closed`, of two groups). */
  readonly kind?: string
}

/** An event as a plugin declares it (`event({ … })`), with the type of its data (`D`). */
export interface EventDecl<D> {
  readonly _tag: "Event"
  readonly label: Text
  readonly description: string
  readonly fields: Readonly<Record<string, RecordFieldType>>
  readonly required: ReadonlyArray<string>
  /** Its fields that hold the id of a row, with the row's kind. */
  readonly ids?: Readonly<Record<string, string>>
  readonly version?: number
  /** Its notice, when it tells the person: named as the event is, in its group, or as it says. */
  readonly notice?: EventNoticeOptions
  /** The type of its data, never there at run time. */
  readonly "~data"?: D
}

// biome-ignore lint/suspicious/noExplicitAny: any event's data
type AnyEventDecl = EventDecl<any>

/**
 * An event a plugin records: its name for people, what it is for Claude (`description`, in
 * English), the fields of its data, and its notice when it tells the person. Declared in a group
 * named after a kind of the plugin's store, it is about one of its rows (`Journal.append`).
 */
// biome-ignore lint/complexity/noBannedTypes: an event without fields has empty data
export const event = <const F extends EventFields = {}>(declaration: {
  readonly label: Text
  /** In English: what a model and an editor read about it. */
  readonly description: string
  readonly fields?: F
  /** 1 without it; one more each time an optional field is added. */
  readonly version?: number
  readonly notice?: EventNoticeOptions
}): EventDecl<DataOf<F>> => {
  const fields: ReadonlyArray<[string, FieldDecl<unknown>]> = Object.entries(
    declaration.fields ?? {},
  )
  const ids = fields.flatMap(([name, one]) => (one.idOf === undefined ? [] : [[name, one.idOf]]))
  return {
    _tag: "Event",
    label: declaration.label,
    description: declaration.description,
    fields: Object.fromEntries(fields.map(([name, one]) => [name, one.type])),
    required: fields.filter(([, one]) => !one.optional).map(([name]) => name),
    ...(ids.length === 0 ? {} : { ids: Object.fromEntries(ids) }),
    ...(declaration.version === undefined ? {} : { version: declaration.version }),
    ...(declaration.notice === undefined ? {} : { notice: declaration.notice }),
  }
}

/** A notice told without an event of its own (`notice({ … })`). */
export interface NoticeDecl extends NoticeOptions {
  readonly _tag: "Notice"
}

/** A notice the plugin tells without an event of its own: its name is its key in `notices`. */
export const notice = (options: NoticeOptions): NoticeDecl => ({ _tag: "Notice", ...options })

/**
 * The events of a plugin, by name: `{ name: event(…) }`, or `{ kind: { name: event(…) } }` where
 * `kind` is a kind of its store, each event of the group then about one of its rows. A group has
 * no event named `byName`.
 */
export type EventsDeclaration = Readonly<
  Record<string, AnyEventDecl | Readonly<Record<string, AnyEventDecl>>>
>

/** The notices a plugin tells without an event of their own, by name. */
export type NoticesDeclaration = Readonly<Record<string, NoticeDecl>>

/**
 * One event of a plugin's handle (`Plugin.events.merge_request.ready`): what `Events.dispatch`,
 * `Journal.append` and `Notifications.notify` take, its data typed `D`.
 */
export interface EventRef<D> {
  readonly _tag: "EventRef"
  /** Its owner: the plugin's id, or `custom`. */
  readonly plugin: string
  /** Its full name, as everyone reads it (`gitlab.merge_request.ready`). */
  readonly name: string
  /** The kind of the plugin's store it is about, when it is in that kind's group. */
  readonly entity: string | undefined
  /** The kind of its notice, when it tells the person (`ready`). */
  readonly notice: string | undefined
  /** The type of its data, never there at run time. */
  readonly "~data"?: D
}

/** An event about a row of the plugin's store: what `Journal.append` takes. */
export interface EntityEventRef<D> extends EventRef<D> {
  readonly entity: string
}

/** A notice of a plugin's handle told without an event (`Plugin.notices.message`). */
export interface NoticeRef {
  readonly _tag: "NoticeRef"
  readonly plugin: string
  readonly kind: string
}

type DataOfDecl<E> = E extends EventDecl<infer D> ? D : never

/** The references of one group of events, and `byName` for a name computed at run time. */
export type GroupRefs<G> = {
  readonly [K in keyof G]: EntityEventRef<DataOfDecl<G[K]>>
} & {
  /**
   * The event of this group named `name`, when the name is computed: its data is the union of
   * the group's, less precise, and still checked by the core when it is recorded.
   */
  readonly byName: (name: keyof G & string) => EntityEventRef<DataOfDecl<G[keyof G]>>
}

/** The references of the events `E`, by name, and by group. */
export type EventRefs<E> = E extends EventsDeclaration
  ? {
      readonly [K in keyof E]: E[K] extends AnyEventDecl
        ? EventRef<DataOfDecl<E[K]>>
        : GroupRefs<E[K]>
    }
  : // biome-ignore lint/complexity/noBannedTypes: a plugin that records no event has none
    {}

/** The references of the notices `N`, by name. */
export type NoticeRefs<N> = N extends NoticesDeclaration
  ? { readonly [K in keyof N]: NoticeRef }
  : // biome-ignore lint/complexity/noBannedTypes: a plugin that tells nothing apart has none
    {}

const isEvent = (entry: unknown): entry is AnyEventDecl =>
  typeof entry === "object" && entry !== null && (entry as { _tag?: unknown })._tag === "Event"

/** One event of a declaration: its local name (`merge_request.ready`), its name, its group. */
interface Flat {
  readonly local: string
  readonly name: string
  readonly group: string | undefined
  readonly decl: AnyEventDecl
}

/** Every event of `declaration`, in order. */
const flatOf = (declaration: EventsDeclaration): ReadonlyArray<Flat> =>
  Object.entries(declaration).flatMap(
    ([key, entry]): ReadonlyArray<Flat> =>
      isEvent(entry)
        ? [{ local: key, name: key, group: undefined, decl: entry }]
        : Object.entries(entry).map(([name, decl]) => ({
            local: `${key}.${name}`,
            name,
            group: key,
            decl,
          })),
  )

/** The references of the events `declaration` of the plugin `plugin`. */
export const eventRefsOf = <E extends EventsDeclaration>(
  plugin: string,
  declaration: E,
): EventRefs<E> => {
  const refOf = (local: string, name: string, group: string | undefined, decl: AnyEventDecl) =>
    ({
      _tag: "EventRef",
      plugin,
      name: `${plugin}.${local}`,
      entity: group,
      notice: decl.notice === undefined ? undefined : (decl.notice.kind ?? name),
    }) satisfies EventRef<unknown>
  return Object.fromEntries(
    Object.entries(declaration).map(([key, entry]) => {
      if (isEvent(entry)) return [key, refOf(key, key, undefined, entry)]
      const group: Record<string, EventRef<unknown>> = Object.fromEntries(
        Object.entries(entry).map(([name, decl]) => [
          name,
          refOf(`${key}.${name}`, name, key, decl),
        ]),
      )
      const byName = (name: string) => {
        const found = group[name]
        // A name the types allow is one of the group's: anything else is a bug of the plugin.
        if (found === undefined) throw new Error(`No event "${name}" in the group "${key}".`)
        return found
      }
      return [key, { ...group, byName }]
    }),
  ) as EventRefs<E>
}

/** The references of the notices `declaration` of the plugin `plugin`. */
export const noticeRefsOf = <N extends NoticesDeclaration>(
  plugin: string,
  declaration: N,
): NoticeRefs<N> =>
  Object.fromEntries(
    Object.keys(declaration).map((kind) => [
      kind,
      { _tag: "NoticeRef", plugin, kind } satisfies NoticeRef,
    ]),
  ) as NoticeRefs<N>

/** The kinds of event of `declaration`, as the core reads them: local names, in order. */
export const eventDeclarationsOf = (
  declaration: EventsDeclaration,
): ReadonlyArray<EventDeclaration> =>
  flatOf(declaration).map(({ local, group, decl }) => ({
    name: local,
    label: decl.label,
    description: decl.description,
    fields: decl.fields,
    ...(decl.required.length === 0 ? {} : { required: decl.required }),
    ...(group === undefined ? {} : { entity: group }),
    ...(decl.ids === undefined ? {} : { ids: decl.ids }),
    ...(decl.version === undefined ? {} : { version: decl.version }),
  }))

const noticeKindOf = (kind: string, options: NoticeOptions): NoticeKind => ({
  kind,
  label: options.label,
  help: options.help,
  level: options.level,
  ...(options.defaultOn === undefined ? {} : { defaultOn: options.defaultOn }),
})

/**
 * The kinds of notice of a plugin, as the core reads them: those of its events, each named as its
 * event is in its group (`pipelineFailed`) or as it says, then those told apart, by their keys.
 */
export const noticeKindsOf = (
  events: EventsDeclaration,
  notices: NoticesDeclaration,
): ReadonlyArray<NoticeKind> => [
  ...flatOf(events).flatMap(({ name, decl }) =>
    decl.notice === undefined ? [] : [noticeKindOf(decl.notice.kind ?? name, decl.notice)],
  ),
  ...Object.entries(notices).map(([kind, options]) => noticeKindOf(kind, options)),
]

/**
 * A custom event (`custom.<name>`), which no one declares: recorded for the person, its data
 * untyped.
 */
export const customEvent = (name: string): EventRef<Readonly<Record<string, unknown>>> => ({
  _tag: "EventRef",
  plugin: CUSTOM_OWNER,
  name: customEventName(name),
  entity: undefined,
  notice: undefined,
})
