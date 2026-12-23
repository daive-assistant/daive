import { coreCatalogs, type Refused, type Text } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { type Connection, OperationFailed, type SessionCall, SessionTools } from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import {
  filterOf,
  NotionPlugin,
  PAGE_KIND,
  pageLabelOf,
  pageMatches,
  pageNameOf,
} from "../../shared/index.ts"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"
import { aboutOf, fencedOf, holdsWords, pieceOf, readingText } from "../domain/reading.ts"
import type { Drifts } from "./drift.ts"
import { type Follows, isDatabase, statusOf } from "./follows.ts"
import { isOutside } from "./kind.ts"
import type { Pages } from "./pages.ts"
import type { Shown } from "./shown.ts"
import type { HeldPage, Sources } from "./sources.ts"

/**
 * The three tools Claude reads Notion with (`NotionPlugin.tools`), given to every session, their
 * answers of trust `team`, marked outside when the followed thing says so:
 *
 * - `read_page`: `confirm.when` is `!shown.has(shown.find(page))`, at once and from memory. Its
 *   card shows the page's title, which Daive reads for me and Claude never learns when I say no.
 *   In a session nobody is behind (`grant.behind` `nobody`), its preview refuses, without a card
 *   nor the title. Its handler checks « shown » again, since it may have changed while the card
 *   waited. The text goes out as Notion writes it, `CUT_AT` characters at a time; one of a shown
 *   page goes to `drifts.given`, one read with a card does not, and shows nothing.
 * - `search_pages`: from the copy, shown pages only; `everywhere` asks, with its words.
 * - `list_rows`: from the copy, a followed database only.
 */

/** The most pages a search or a list gives. */
export const FOUND_AT_MOST = 50

/** The longest search of all my Notion: its words stand whole on the card. */
const WORDS_AT_MOST = 200

/** What Claude reads when a page it could read stopped being shown, or never was. */
const ASK_AGAIN =
  "The person does not show this page any more: nothing was read. Call again to ask them."

const NAMES_NONE =
  "No page the person has shown has this key or title. Give its address in Notion or its id: the person is asked first when they have not shown it."

const fail = (message: string) => Effect.fail({ message })

const words = (text: string): string => text.trim().replace(/\s+/g, " ")

export const registerTools = (input: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly pages: Pages
  readonly drifts: Drifts
}): Effect.Effect<void, never, SessionTools | Scope.Scope> =>
  Effect.gen(function* () {
    const { api, connection, follows, shown, sources, pages, drifts } = input
    const tools = yield* SessionTools
    const registry = new CatalogRegistry({ warn: () => undefined })
    for (const one of [...coreCatalogs, M]) registry.register(one)
    const english = (text: Text): string => registry.render(text, "en")

    /** What I am told, and Claude in English. */
    const refusedOf = (message: Text, reason = english(message)) =>
      new OperationFailed({ message, reason })
    const unread = ({ message }: Refused) =>
      refusedOf(message, `Nothing was read. ${english(message)}`)

    /** Why a call that asks me is refused at once: nobody is there to answer. */
    const nobodyAsked = ({ session }: SessionCall) =>
      session.grant.behind === "nobody"
        ? Effect.fail(
            refusedOf(
              M.text("read.nobody"),
              "Nobody is behind this session to be asked: it reads only the pages the person has shown. Do not retry.",
            ),
          )
        : Effect.void

    /** The session read what people outside my company wrote. */
    const mark = (outside: boolean, call: SessionCall) =>
      outside ? (call.markOutside ?? Effect.void) : Effect.void
    const markPages = (held: ReadonlyArray<HeldPage>, call: SessionCall) =>
      mark(
        held.some((one) => isOutside(one, follows.all())),
        call,
      )

    /** Every page shown now that the copy holds, latest edit first. */
    const shownPages = Effect.gen(function* () {
      const found = new Map<string, HeldPage>()
      for (const { id } of follows.all().filter(isDatabase)) {
        for (const held of yield* sources.rows(id)) {
          if (!found.has(held.page.id)) found.set(held.page.id, held)
        }
      }
      for (const id of shown.ids()) {
        if (found.has(id)) continue
        const held = yield* sources.held(id)
        if (held !== null) found.set(id, held)
      }
      return [...found.values()]
        .filter(({ page }) => shown.has(page.id))
        .toSorted((a, b) => b.page.editedAt.localeCompare(a.page.editedAt))
    })

    /** The page shown that `text` names by what a sentence calls it (`pageLabelOf`), when only one does. */
    const labelled = (text: string) =>
      Effect.map(shownPages, (all) => {
        const label = words(text)
        const named = all.filter(({ page }) => {
          const title = words(page.title)
          return title !== "" ? [title, pageLabelOf({ ...page, title })].includes(label) : false
        })
        return named.length === 1 ? (named[0]?.page.id ?? null) : null
      })

    const listed = (held: ReadonlyArray<HeldPage>, total: number, none: string) =>
      total === 0
        ? none
        : [
            total > held.length
              ? `The ${held.length} edited last, of ${total}: narrow it to see the others.`
              : `${total} found, latest edit first.`,
            fencedOf(held.map(({ page, database }) => aboutOf(page, database))),
          ].join("\n\n")

    /** The page each card named: it is drawn on the very arguments its handler gets. */
    const onCard = new WeakMap<object, string>()

    yield* tools.register(NotionPlugin.tools.read_page, {
      everywhere: true,
      trust: "team",
      label: M.text("tool.read"),
      confirm: {
        when: ({ page }) =>
          Effect.sync(() => {
            const id = shown.find(page)
            return id !== null && !shown.has(id)
          }),
        preview: (args, call) =>
          Effect.gen(function* () {
            yield* nobodyAsked(call)
            const id = shown.find(args.page)
            if (id === null) return yield* refusedOf(M.text("state.notFound"), NAMES_NONE)
            const { title, icon } = yield* Effect.mapError(pages.title(id), unread)
            onCard.set(args, id)
            const name = words(title) || pageNameOf({ id, key: null })
            return {
              operation: NotionPlugin.tools.read_page.fullName,
              label: M.text("read.title"),
              target: { kind: PAGE_KIND, id, label: icon === null ? name : `${icon} ${name}` },
              text: null,
              facts: [
                { label: M.text("read.notShown"), value: "" },
                ...(args.transcript === true
                  ? [{ label: M.text("read.transcript"), value: "" }]
                  : []),
              ],
            }
          }),
        allow: M.text("read.allow"),
        deny: M.text("read.deny"),
      },
      handler: (args, call) =>
        Effect.gen(function* () {
          const asked = call.asked === true ? (onCard.get(args) ?? null) : null
          const id = asked ?? shown.find(args.page) ?? (yield* labelled(args.page))
          if (id === null) return yield* fail(NAMES_NONE)
          if (asked === null && !shown.has(id)) return yield* fail(ASK_AGAIN)
          const transcript = args.transcript === true
          const read = yield* pages
            .read(id, { transcript })
            .pipe(Effect.mapError((refused) => ({ message: unread(refused).reason })))
          // It may have been taken back while it was read.
          const isShown = shown.has(id)
          if (asked === null && !isShown) return yield* fail(ASK_AGAIN)
          const { held, text, fromCopy } = read
          const from = args.from ?? 0
          const piece = pieceOf(text.markdown, from)
          if (piece === null) {
            return yield* fail(`Its text ends at ${text.markdown.length}: nothing is left to read.`)
          }
          // Read from its start: the rest of a text cut in pieces keeps the start it had.
          if (isShown && piece.start === 0) {
            // A transcript is not in the text that is read again: it would look like a change.
            const watched = transcript ? yield* sources.text(id) : text
            if (watched !== null) {
              yield* drifts.given({
                page: id,
                snapshot: {
                  title: held.page.title,
                  status: held.page.status,
                  statusOf: statusOf(follows.all(), held.page.source, held.follow),
                  text: watched.markdown,
                },
                session: call.session.id,
              })
            }
          }
          yield* markPages([held], call)
          return readingText({
            page: held.page,
            database: held.database,
            text,
            piece,
            once: !isShown,
            fromCopy,
          })
        }),
    })

    yield* tools.register(NotionPlugin.tools.search_pages, {
      everywhere: true,
      trust: "team",
      label: M.text("tool.search"),
      confirm: {
        when: ({ everywhere }) => Effect.succeed(everywhere === true),
        preview: (args, call) =>
          Effect.gen(function* () {
            yield* nobodyAsked(call)
            const said = words(args.words)
            if (said === "" || said.length > WORDS_AT_MOST) {
              return yield* refusedOf(
                M.text("search.badWords"),
                `Give 1 to ${WORDS_AT_MOST} characters to look for.`,
              )
            }
            yield* Effect.mapError(connection.current, ({ message }) => refusedOf(message))
            return {
              operation: NotionPlugin.tools.search_pages.fullName,
              label: M.text("search.title"),
              target: null,
              text: null,
              facts: [
                { label: M.text("search.asks", { words: said }), value: "" },
                { label: M.text("search.reads"), value: "" },
              ],
            }
          }),
        allow: M.text("search.allow"),
        deny: M.text("search.deny"),
      },
      handler: (args, call) =>
        Effect.gen(function* () {
          const said = words(args.words)
          if (said === "") return yield* fail("Give the words to look for.")
          if (args.everywhere !== true) {
            const all = (yield* shownPages).filter(({ page }) => holdsWords(page, said))
            const held = all.slice(0, FOUND_AT_MOST)
            yield* markPages(held, call)
            return listed(
              held,
              all.length,
              "None of the pages the person has shown has these words in its title, key or properties.",
            )
          }
          const notion = yield* Effect.mapError(connection.current, ({ message }) => ({
            message: english(message),
          }))
          const found = (yield* api.search(notion, said).pipe(
            Effect.mapError((error) => ({
              message: `Nothing was searched. ${english(connection.failedOf(error).message)}`,
            })),
          )).slice(0, FOUND_AT_MOST)
          if (found.length === 0) return "No title in the person's Notion has these words."
          // Where a title comes from is not said: it may be from what people outside write.
          yield* mark(
            follows.all().some((one) => one.outside),
            call,
          )
          return [
            "Titles only. Reading a page that is not shown asks the person first.",
            fencedOf(
              found.map(({ id, title, url, kind }) =>
                kind === "page"
                  ? { page: id, title, url, shown: shown.has(id) }
                  : { database: id, title, url },
              ),
            ),
          ].join("\n\n")
        }),
    })

    yield* tools.register(NotionPlugin.tools.list_rows, {
      everywhere: true,
      trust: "team",
      label: M.text("tool.rows"),
      handler: (args, call) =>
        Effect.gen(function* () {
          const databases = follows.all().filter(isDatabase)
          const wanted = words(args.follow).toLowerCase()
          const named = databases.filter(({ name }) => words(name).toLowerCase() === wanted)
          const [follow] = named
          if (follow === undefined || named.length > 1) {
            const names = databases.map(({ name }) => JSON.stringify(name)).join(", ")
            return yield* fail(
              named.length > 1
                ? `The person follows several databases of this name: ask them to rename one.`
                : names === ""
                  ? "The person follows no database."
                  : `The person follows no database of this name. They follow: ${names}.`,
            )
          }
          const filter = filterOf(args.filter)
          if (filter._tag === "Error") {
            return yield* fail(
              `This filter cannot be read, at character ${filter.error.at}: ${english(filter.error.message)}`,
            )
          }
          const me = sources.account()?.user.name || null
          const all = (yield* sources.rows(follow.id)).filter(
            ({ page }) => shown.has(page.id) && pageMatches(filter.filter, page, me),
          )
          const held = all.slice(0, FOUND_AT_MOST)
          yield* markPages(held, call)
          return listed(held, all.length, "No row matches.")
        }),
    })
  })
