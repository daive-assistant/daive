import type { Text } from "@daive/sdk/contracts"
import { type Connection, PluginSettings, type RemoteError } from "@daive/sdk/server"
import { Data, Effect, Fiber, type Scope, Semaphore } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import {
  addressOf,
  type DatabaseInfo,
  idOf,
  type PageComment,
  type PropertyInfo,
  type PropertyValue,
} from "../../shared/index.ts"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"
import { expectedAfter, type OwnWrite, replacedOnce } from "../domain/drift.ts"
import { wakesUp } from "../domain/inert.ts"
import {
  headingOf,
  isCommentThere,
  isSameValue,
  isTextThere,
  timesIn,
  wordsAsText,
} from "../domain/places.ts"
import { type NotionWrite, type Parent, requestOf } from "../domain/writes.ts"
import type { Drifts } from "./drift.ts"
import { type Follows, isDatabase, useOfPage } from "./follows.ts"
import { readSettings } from "./settings.ts"
import type { Shown } from "./shown.ts"
import type { Sources } from "./sources.ts"

/**
 * The one door through which Daive writes to Notion: the only file that calls `api.write`, each
 * write sent once and never again, inside `sources.writing`. For each page, under a lock of its
 * own:
 *
 * 1. it may leave, read now and not when the card was shown: my note, when I chose a notes
 *    database and it goes there; anything else, when `allowWrites` is on and its page (or its
 *    parent) is shown, or its parent is a database I follow;
 * 2. where it goes is read again, so that a Notion that cannot be reached leaves nothing in doubt:
 *    a text to replace that is gone or there twice, a heading or a thread that is not there, a
 *    value that is no longer the one the card showed, a list Notion gave only a part of, each
 *    refuses the whole write; and what 1. says must still hold;
 * 3. the write is sent, once;
 * 4. without a sure answer: a new page is `unknown` at once; a change is looked for in the page,
 *    read again, and is done when it is there, `unknown` otherwise;
 * 5. `drifts.wrote`, so that Daive's own write is no drift, and the copy reads the page again.
 *
 * A write `requestOf` gives `null` for is refused, nothing sent. The answer may name no page (`id`
 * `null`: not sure) nor its address (`url` `null`: `addressOf(id)`). A heading to insert after is
 * found in the page read again: Notion takes its whole line (`## Decisions`). A title set is told
 * to `drifts.wrote` too.
 *
 * A write that is leaving ends as it must even when whoever asked for it is gone: it runs in the
 * scope of the plugin. One that is not leaving yet (it waits for its turn, or reads where it goes)
 * is given up with them.
 *
 * Whose text leaves is not its concern: Claude's is made inert before it gets here (`inertOf`),
 * mine leaves as I wrote it.
 */

/**
 * A write that did not go, or whose end is not known: in my words, and in English for a model,
 * which is told never to send it again as it is. Never Notion's message.
 */
export class WriteFailed extends Data.TaggedError("WriteFailed")<{
  readonly message: Text
  readonly reason: string
  /**
   * `refused`: nothing was written; `unreachable`: nothing left, Notion was not reached at all;
   * `unknown`: it may be there already.
   */
  readonly outcome: "refused" | "unreachable" | "unknown"
}> {}

/** One property to set: what it was when the card was shown, and what it becomes. */
export interface PropertyChange {
  readonly property: PropertyInfo
  readonly before: PropertyValue | null
  readonly after: PropertyValue
  /** `after` as Notion takes it (`writableOf`). */
  readonly sent: unknown
}

export interface NewPage {
  readonly parent: Parent
  readonly title: string
  /** By id, as Notion takes them; empty for a note. */
  readonly properties: Readonly<Record<string, unknown>>
  readonly text: string
  /** Nobody is notified: always, but when I asked Claude to notify someone. */
  readonly quiet: boolean
  /** `note`: mine, from `SendNote`: it goes without `allowWrites`, to my notes database alone. */
  readonly as: "note" | "page"
}

export interface Writer {
  /** `allowWrites`, now: read again each time, it may change while a card waits. */
  readonly allowed: Effect.Effect<boolean>
  /** Whether Claude may propose a write on the page `id` now; fails with why. */
  readonly mayWrite: (id: string) => Effect.Effect<void, WriteFailed>
  /**
   * Every property of a page shown and the source it is a row of, `null` for a page alone, read
   * from Notion now: what a card of `set_properties` shows, and what may be written there.
   */
  readonly valuesOf: (page: string) => Effect.Effect<
    {
      readonly database: DatabaseInfo | null
      /** By property id. */
      readonly properties: Readonly<Record<string, PropertyValue>>
      readonly locked: boolean
    },
    WriteFailed
  >
  /** The properties a new row of a database I follow may have, read from Notion now. */
  readonly databaseOf: (source: string) => Effect.Effect<DatabaseInfo, WriteFailed>
  /** The address of the database that holds `source`, for me to look there. */
  readonly lookAt: (source: string) => Effect.Effect<string>
  /** `edit_page`: the one place where `old` is becomes `new`. */
  readonly replace: (input: {
    readonly page: string
    readonly old: string
    readonly new: string
  }) => Effect.Effect<void, WriteFailed>
  /** `add_to_page`: at the end, or after the heading `after`. */
  readonly insert: (input: {
    readonly page: string
    readonly text: string
    readonly after: string | null
  }) => Effect.Effect<void, WriteFailed>
  readonly setProperties: (input: {
    readonly page: string
    readonly changes: ReadonlyArray<PropertyChange>
    readonly quiet: boolean
  }) => Effect.Effect<void, WriteFailed>
  readonly comment: (input: {
    readonly page: string
    readonly text: string
    readonly discussion: string | null
  }) => Effect.Effect<void, WriteFailed>
  readonly create: (
    page: NewPage,
  ) => Effect.Effect<{ readonly id: string; readonly url: string }, WriteFailed>
}

/** What the person hears and what the model does when a write is refused before anything left. */
const refused = (message: Text, reason: string): WriteFailed =>
  new WriteFailed({
    message,
    reason: `${reason} Nothing was written. Do not retry.`,
    outcome: "refused",
  })

/**
 * Whether Notion may have taken a write it did not answer: nothing, a failure on its side, or the
 * vault, which sends it, saying that it left before it was cut.
 */
const isUnanswered = (error: RemoteError): boolean =>
  error.reason === "unreachable" ||
  (error.reason === "secret" && error.refusal?.left === true) ||
  error.reason === "unexpected" ||
  (error.reason === "failed" && (error.status === null || error.status >= 500))

const unknown = (what: string): WriteFailed =>
  new WriteFailed({
    message: M.text("write.unknown"),
    reason: `Notion did not answer: ${what} may be there already. Read it before deciding. Do not retry.`,
    outcome: "unknown",
  })

/** Why `old` cannot become `next` in `markdown`, `null` when it can: for the card, and as it leaves. */
export const replacementProblem = (
  markdown: string,
  old: string,
  next: string,
): WriteFailed | null => {
  if (timesIn(markdown, old) === 0) {
    return refused(
      M.text("write.oldMissing"),
      "`old` is not in the page as it is now. Read the page again (read_page) and quote it exactly.",
    )
  }
  // Two that overlap are two for Notion as well.
  if (replacedOnce(markdown, old, `${old} `) === markdown) {
    return refused(
      M.text("write.oldTwice"),
      "`old` is more than once in the page. Read the page again (read_page) and quote more around it.",
    )
  }
  return wakesUp(markdown, old, next)
    ? refused(
        M.text("write.wakes"),
        "This replacement would turn a text of the page into a live mention, image or block. Quote whole lines, and leave their escapes and their code as they are.",
      )
    : null
}

/** The line to insert after, for the heading `after`; `null`: at the end. */
export const placeAfter = (
  markdown: string,
  after: string | null,
): Effect.Effect<string | null, WriteFailed> => {
  if (after === null) return Effect.succeed(null)
  const found = headingOf(markdown, after)
  if (found._tag === "Found") return Effect.succeed(found.line)
  return Effect.fail(
    found._tag === "Missing"
      ? refused(
          M.text("write.headingMissing", { heading: after }),
          `The page has no heading "${after}" now. Read the page again (read_page).`,
        )
      : refused(
          M.text("write.headingTwice", { heading: after }),
          `"${after}" does not name one place of the page for sure. Leave \`after\` out, or use edit_page.`,
        ),
  )
}

/** The thread `wanted` of the page, open among `comments`; `null`: none was named. */
export const threadOf = (
  comments: ReadonlyArray<PageComment>,
  wanted: string | null,
): Effect.Effect<string | null, WriteFailed> => {
  if (wanted === null) return Effect.succeed(null)
  const id = idOf(wanted)
  return id !== null && comments.some((one) => one.discussion === id)
    ? Effect.succeed(id)
    : Effect.fail(
        refused(
          M.text("write.threadMissing"),
          "The page has no such open thread. Read the page again (read_page) for the threads it has.",
        ),
      )
}

const addressOfDatabase = (database: DatabaseInfo): string =>
  database.url !== "" ? database.url : addressOf(database.database ?? database.id)

/** Where Notion opens when Daive does not know the address of a database. */
const NOTION_HOME = "https://app.notion.com"

export const makeWriter = (input: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly drifts: Drifts
}): Effect.Effect<Writer, never, PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const { api, connection, follows, shown, sources, drifts } = input
    const settings = yield* PluginSettings
    const scope = yield* Effect.scope
    const locks = new Map<string, Semaphore.Semaphore>()

    const allowed = Effect.map(
      Effect.provideService(readSettings, PluginSettings, settings),
      (read) => read.allowWrites,
    )

    /**
     * One write at a time on `id`. From `leaves` on, which `write` runs last before it sends, it
     * ends whoever waits for it: a session stopped or a time limit never leaves a write half known.
     * Before, it goes with them: nothing leaves that nobody waits for any more.
     */
    const inTurn = <A>(
      id: string,
      write: (leaves: Effect.Effect<void>) => Effect.Effect<A, WriteFailed>,
    ) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const lock = locks.get(id) ?? Semaphore.makeUnsafe(1)
          locks.set(id, lock)
          let leaving = false
          const leaves = Effect.sync(() => {
            leaving = true
          })
          const fiber = yield* Effect.forkIn(lock.withPermit(write(leaves)), scope)
          return yield* restore(Fiber.join(fiber)).pipe(
            Effect.onInterrupt(() =>
              Effect.suspend(() => (leaving ? Effect.void : Fiber.interrupt(fiber))),
            ),
          )
        }),
      )

    // ——— What must hold ———

    const connected = Effect.gen(function* () {
      const c = yield* connection.optional
      return c === null
        ? yield* refused(M.text("connect.title"), "Notion is not connected in Daive.")
        : c
    })

    const writesOn = Effect.gen(function* () {
      if (yield* allowed) return
      return yield* refused(
        M.text("write.off"),
        "Daive may not write to Notion: the person has not allowed it in the Notion settings.",
      )
    })

    /** A write to the page `id` may leave, now. */
    const gate = (id: string) =>
      Effect.gen(function* () {
        yield* writesOn
        if (!shown.has(id)) {
          return yield* refused(
            M.text("shown.notShown"),
            "The person has not shown this page. Ask them to open it in Daive.",
          )
        }
        return yield* connected
      })

    /** A new page may be made there, now. */
    const gateOfNew = (page: Pick<NewPage, "parent" | "as">) =>
      Effect.gen(function* () {
        const { parent } = page
        if (page.as === "note") {
          const notes = follows.notes()
          if (notes === null || parent._tag !== "Source" || parent.source !== notes.what.source) {
            return yield* refused(
              M.text("write.noNotes"),
              "The person has not chosen a database for their notes.",
            )
          }
          return yield* connected
        }
        yield* writesOn
        const open =
          parent._tag === "Page"
            ? shown.has(parent.page)
            : follows.all().some((one) => isDatabase(one) && one.what.source === parent.source)
        if (!open) {
          return yield* refused(
            M.text("write.badPlace"),
            "The person does not follow this database, and has not shown this page.",
          )
        }
        return yield* connected
      })

    // ——— What Notion answers ———

    /** Why Notion could not be read before writing: nothing left. */
    const unread = (error: RemoteError): WriteFailed => {
      switch (error.reason) {
        case "unreachable":
          return new WriteFailed({
            message: M.text("write.unread"),
            reason: "Notion cannot be reached. Nothing was written. Do not retry.",
            outcome: "unreachable",
          })
        case "failed":
        case "unexpected":
          return refused(
            M.text("write.unread"),
            "Notion could not be read before writing, so Daive did not write.",
          )
        default:
          return notTaken(error)
      }
    }

    /** Why Notion, or the vault before it, did not take a write: never Notion's own message. */
    const notTaken = (error: RemoteError): WriteFailed => {
      switch (error.reason) {
        case "refused":
          return refused(M.text("write.refused"), "Notion refused the token.")
        case "forbidden":
          return refused(M.text("write.forbidden"), "The person cannot write there in Notion.")
        case "limited":
          return refused(M.text("write.limited"), "Notion asks to slow down.")
        case "missing":
          return refused(
            M.text("state.notFound"),
            "This does not exist in Notion, or the person cannot see it.",
          )
        case "secret":
          return refused(
            connection.failedOf(error).message,
            "The person's vault did not send the token.",
          )
        default:
          return refused(M.text("write.failed"), "Notion refused the change.")
      }
    }

    const reading = <A>(read: Effect.Effect<A, RemoteError>) => Effect.mapError(read, unread)

    // ——— Sending ———

    /**
     * `write` sent, once: whether Notion answered that it is done. `false` without a sure answer; a
     * refusal fails.
     */
    const sent = (c: NotionConnection, write: NotionWrite) =>
      Effect.gen(function* () {
        const request = requestOf(write)
        if (request === null) {
          return yield* refused(M.text("write.failed"), "This is not a write Daive sends.")
        }
        return yield* api.write(c, request).pipe(
          Effect.map((written) => ({ sure: true, written }) as const),
          Effect.catch((error) =>
            isUnanswered(error)
              ? Effect.succeed({ sure: false } as const)
              : Effect.fail(notTaken(error)),
          ),
        )
      })

    /** The copy reads the page again, on its own, while it is shown. */
    const readAgain = (page: string) =>
      Effect.suspend(() => (shown.has(page) ? sources.read(page) : Effect.void)).pipe(
        Effect.ignore,
        Effect.forkIn(scope),
        Effect.asVoid,
      )

    /**
     * A change of the page `page`: `prepare` reads where it goes and gives the write, how to see
     * that it is there (`isThere`) and what it makes of the page.
     */
    const changing = (
      page: string,
      prepare: (c: NotionConnection) => Effect.Effect<
        {
          readonly write: NotionWrite
          readonly isThere: Effect.Effect<boolean, RemoteError>
          readonly makes: ReadonlyArray<OwnWrite>
        },
        WriteFailed
      >,
    ) =>
      inTurn(page, (leaves) =>
        Effect.gen(function* () {
          const { write, isThere, makes } = yield* prepare(yield* gate(page))
          // Read again as it leaves: writing may be off by now, or the page taken back.
          const c = yield* gate(page)
          const change = Effect.gen(function* () {
            const answer = yield* sent(c, write)
            // Not answered: Notion may have it. Look for it, never send it again.
            if (!answer.sure && !(yield* Effect.orElseSucceed(isThere, () => false))) {
              return yield* unknown("the change")
            }
            for (const one of makes) yield* drifts.wrote(page, one)
          })
          yield* leaves
          yield* sources.writing(page, change).pipe(Effect.ensuring(readAgain(page)))
        }),
      )

    /** The change of a text into what `own` makes of it, `added` being what it puts there. */
    const textChange = (
      c: NotionConnection,
      page: string,
      before: string,
      own: OwnWrite,
      added: string,
    ) => ({
      isThere: Effect.map(api.markdown(c, page), ({ markdown }) =>
        isTextThere({
          before,
          expected: expectedAfter({ title: "", status: null, text: before }, own).text,
          added,
          now: markdown,
        }),
      ),
      makes: [own],
    })

    const replace = Effect.fn("notion.Writer.replace")(function* (what: {
      readonly page: string
      readonly old: string
      readonly new: string
    }) {
      const { page, old } = what
      yield* changing(page, (c) =>
        Effect.gen(function* () {
          const { markdown } = yield* reading(api.markdown(c, page))
          const problem = replacementProblem(markdown, old, what.new)
          if (problem !== null) return yield* problem
          return {
            write: { _tag: "Replace", page, old, new: what.new },
            ...textChange(c, page, markdown, { _tag: "Replace", old, new: what.new }, what.new),
          }
        }),
      )
    })

    const insert = Effect.fn("notion.Writer.insert")(function* (what: {
      readonly page: string
      readonly text: string
      readonly after: string | null
    }) {
      const { page, text } = what
      yield* changing(page, (c) =>
        Effect.gen(function* () {
          const { markdown } = yield* reading(api.markdown(c, page))
          const after = yield* placeAfter(markdown, what.after)
          return {
            write: { _tag: "Insert", page, text, after },
            ...textChange(c, page, markdown, { _tag: "Insert", text, after }, text),
          }
        }),
      )
    })

    const setProperties = Effect.fn("notion.Writer.setProperties")(function* (what: {
      readonly page: string
      readonly changes: ReadonlyArray<PropertyChange>
      readonly quiet: boolean
    }) {
      const { page, changes, quiet } = what
      yield* changing(page, (c) =>
        Effect.gen(function* () {
          const now = yield* reading(api.page(c, page))
          for (const { property, before } of changes) {
            const held = now.properties[property.id] ?? null
            if ((held?._tag === "People" || held?._tag === "Relation") && held.more) {
              return yield* refused(
                M.text("write.partialList", { property: property.name }),
                `Notion gave only a part of ${property.name}, so Daive never changes it.`,
              )
            }
            if (!isSameValue(held, before)) {
              return yield* refused(
                M.text("write.moved", { property: property.name }),
                `${property.name} changed in Notion since the person was asked. Read the page again.`,
              )
            }
          }
          const shownAs = yield* sources.held(page)
          const status =
            shownAs === null
              ? null
              : useOfPage(follows.all(), shownAs.page.source, shownAs.follow)?.status
          return {
            write: {
              _tag: "Properties",
              page,
              properties: Object.fromEntries(
                changes.map(({ property, sent }) => [property.id, sent]),
              ),
              quiet,
            },
            isThere: Effect.map(api.page(c, page), ({ properties }) =>
              changes.every(({ property, after }) =>
                isSameValue(properties[property.id] ?? null, after),
              ),
            ),
            makes: changes.flatMap(({ property, after }): ReadonlyArray<OwnWrite> => {
              if (property.type === "title" && after._tag === "Text") {
                return [{ _tag: "Title", title: after.text }]
              }
              return property.id === status && after._tag === "Status"
                ? [{ _tag: "Status", status: after.name }]
                : []
            }),
          }
        }),
      )
    })

    const comment = Effect.fn("notion.Writer.comment")(function* (what: {
      readonly page: string
      readonly text: string
      readonly discussion: string | null
    }) {
      const { page, text } = what
      yield* changing(page, (c) =>
        Effect.gen(function* () {
          const before = yield* reading(api.comments(c, page))
          const discussion = yield* threadOf(before, what.discussion)
          const me = sources.account()?.user.id ?? null
          return {
            write: { _tag: "Comment", page, text, discussion },
            isThere: Effect.map(api.comments(c, page), (now) =>
              isCommentThere({ before, now, me, discussion }),
            ),
            makes: [],
          }
        }),
      )
    })

    const create = Effect.fn("notion.Writer.create")(function* (page: NewPage) {
      const { parent, title, properties, text, quiet } = page
      const place = parent._tag === "Source" ? parent.source : parent.page
      return yield* inTurn(place, (leaves) =>
        Effect.gen(function* () {
          const reader = yield* gateOfNew(page)
          // Asked first: a Notion that cannot be reached then leaves no page in doubt.
          yield* parent._tag === "Source"
            ? reading(api.source(reader, place))
            : reading(api.page(reader, place))
          const c = yield* gateOfNew(page)
          yield* leaves
          const answer = yield* sources.writing(
            place,
            Effect.gen(function* () {
              const answer = yield* sent(c, {
                _tag: "Create",
                parent,
                title,
                properties,
                text,
                quiet,
              })
              if (!answer.sure || answer.written.id === null) return yield* unknown("the page")
              const { id, url } = answer.written
              if (parent._tag === "Page") {
                // The parent gains the new page at its end: no one else's change.
                const tag = `<page url="${addressOf(id)}">${wordsAsText(title)}</page>`
                yield* drifts.wrote(place, { _tag: "Insert", text: tag, after: null })
              }
              return { id, url: url ?? addressOf(id) }
            }),
          )
          // Its list, or its parent, shows it without waiting for the next read.
          yield* parent._tag === "Page" ? readAgain(place) : sources.changed(place)
          return answer
        }),
      )
    })

    // ——— What a card reads first ———

    const valuesOf = Effect.fn("notion.Writer.valuesOf")(function* (page: string) {
      const c = yield* gate(page)
      const row = yield* reading(api.page(c, page))
      const { source, properties, locked } = row
      const database = source === null ? null : yield* reading(api.source(c, source))
      return { database, properties, locked }
    })

    const databaseOf = Effect.fn("notion.Writer.databaseOf")(function* (source: string) {
      const c = yield* gateOfNew({ parent: { _tag: "Source", source }, as: "page" })
      return yield* reading(api.source(c, source))
    })

    const lookAt = Effect.fn("notion.Writer.lookAt")(function* (source: string) {
      const held = yield* sources.database(source)
      if (held !== null) return addressOfDatabase(held)
      const c = yield* connection.optional
      if (c === null) return NOTION_HOME
      return yield* api.source(c, source).pipe(
        Effect.map(addressOfDatabase),
        Effect.orElseSucceed(() => NOTION_HOME),
      )
    })

    return {
      allowed,
      mayWrite: Effect.fn("notion.Writer.mayWrite")((id) => Effect.asVoid(gate(id))),
      valuesOf,
      databaseOf,
      lookAt,
      replace,
      insert,
      setProperties,
      comment,
      create,
    } satisfies Writer
  })
