/**
 * One browser per session of Daive: started at its first page, closed with its session, with the
 * plugin, or by itself after a while. Its gestures go one at a time.
 */

import { PluginSettings, Sessions } from "@daive/sdk/server"
import { Clock, Context, Effect, Layer, Option, Schema, Stream, SubscriptionRef } from "effect"
import {
  type Asking,
  BLANK,
  Browser,
  type BrowserState,
  CLOSED,
  type Frame,
  type PanelInput,
  placeOf,
} from "../../shared/index.ts"
import {
  AgentBrowser,
  type Command,
  type ProgramFailed,
  type Reply,
} from "../adapters/AgentBrowser.ts"
import { PageFeed } from "../adapters/PageFeed.ts"
import { isAct, mayChange, streamMessage } from "../domain/input.ts"
import { blocked, dialogOf, type Page, pageOf, readingOf } from "../domain/page.ts"
import { type Hand, makeHand } from "./Hand.ts"
import { WORDS } from "./words.ts"

const StreamStatus = Schema.Struct({ port: Schema.Number })
const Box = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
})

/** A browser that answers no more after this long closed itself for lack of use. */
const IDLE_MS = 30 * 60 * 1000

/** At most this many at once, across the sessions. */
export const MAX_BROWSERS = 4

export interface BrowserFailed {
  /** An English sentence: a model reads it. */
  readonly message: string
}

interface Open {
  /** Who drives it; Claude's gestures take its gate one at a time. */
  readonly hand: Hand
  /** Where its pictures and my inputs go, once I drive. */
  port: number | null
  /** The last page read: what a reference of a call points into. */
  page: Page | null
  /** Origins outside I said yes to opening, while this browser lives. */
  readonly allowed: Set<string>
  usedAt: number
  /** The gesture a card of this session waits on; `waited` once the session says it waits. */
  asking: (Asking & { waited: boolean }) | null
}

export class LiveBrowsers extends Context.Service<
  LiveBrowsers,
  {
    /** The page last read in this session's browser, `null` without one. Starts nothing. */
    readonly page: (session: string) => Effect.Effect<Page | null>
    /**
     * The same read again now, `null` without a page: its whole text, or with `brief` only what
     * can be acted on and the headings. Starts nothing.
     */
    readonly read: (session: string, brief?: boolean) => Effect.Effect<Page | null, BrowserFailed>
    /** Sends the browser to `url`, starting it, and reads the page. */
    readonly open: (session: string, url: string) => Effect.Effect<Page, BrowserFailed>
    /**
     * Runs `commands` on the page and reads it again. `check` sees the page as it is just before,
     * in the same turn: it failing, nothing runs. Gives the page before and after.
     */
    readonly act: (
      session: string,
      commands: ReadonlyArray<Command>,
      check?: (page: Page) => Effect.Effect<void, BrowserFailed>,
    ) => Effect.Effect<
      { readonly before: Page; readonly page: Page; readonly replies: ReadonlyArray<Reply> },
      BrowserFailed
    >
    /**
     * Shows in the panel what a card is about to ask: `label`, on the element `ref` of the page,
     * circled. It stays while the session waits for me. Never fails: a box that cannot be read
     * circles nothing.
     */
    readonly point: (
      session: string,
      asked: {
        readonly label: Asking["label"]
        readonly element: string
        readonly ref: string | null
      },
    ) => Effect.Effect<void>
    readonly allowed: (session: string) => Effect.Effect<ReadonlySet<string>>
    readonly allow: (session: string, origin: string) => Effect.Effect<void>
    /** Sends my browser to `url`, whether or not I drive: an address I type is my gesture. */
    readonly visit: (session: string, url: string) => Effect.Effect<void, BrowserFailed>
    /** The page read for me, `null` without one: it waits for no hand. */
    readonly look: (session: string) => Effect.Effect<Page | null, BrowserFailed>
    readonly take: (session: string) => Effect.Effect<void, BrowserFailed>
    readonly give: (session: string) => Effect.Effect<void>
    /** The three below are refused without the hand. */
    readonly input: (
      session: string,
      inputs: ReadonlyArray<PanelInput>,
    ) => Effect.Effect<void, BrowserFailed>
    readonly goTo: (
      session: string,
      to: "back" | "forward" | "reload",
    ) => Effect.Effect<void, BrowserFailed>
    readonly answer: (
      session: string,
      accept: boolean,
      text: string | undefined,
    ) => Effect.Effect<void, BrowserFailed>
    /** Whether I acted on the page since this was last asked. */
    readonly acted: (session: string) => Effect.Effect<boolean>
    /** Closes the session's browser. */
    readonly stop: (session: string) => Effect.Effect<void>
    /** What the session's panel shows, now and at each change. */
    readonly watch: (session: string) => Stream.Stream<BrowserState>
    /** The pictures of its page, while it is open. */
    readonly frames: (session: string) => Stream.Stream<Frame>
  }
>()("browser/LiveBrowsers") {
  static readonly layer = Layer.effect(
    LiveBrowsers,
    Effect.gen(function* () {
      const program = yield* AgentBrowser
      const sessions = yield* Sessions
      const feed = yield* PageFeed
      const scope = yield* Effect.scope
      const open = new Map<string, Open>()
      const hands = new Map<string, Hand>()
      const states = yield* SubscriptionRef.make<ReadonlyMap<string, BrowserState>>(new Map())
      const show = (session: string, state: BrowserState) =>
        SubscriptionRef.update(states, (all) => new Map(all).set(session, state))
      const settings = yield* PluginSettings
      const showPage = (session: string, page: Page) =>
        Effect.flatMap(settings.read(Browser.settings), ({ trusted }) => {
          const asking = open.get(session)?.asking ?? null
          return show(session, {
            hand: hands.get(session)?.mine() === true ? "me" : "claude",
            dialog: page.dialog,
            _tag: "Live",
            url: page.url,
            title: page.title,
            place: placeOf(page.url, trusted),
            asking:
              asking === null
                ? null
                : { label: asking.label, element: asking.element, box: asking.box },
          })
        })

      /** The card of `session` was answered: nothing is circled any more. */
      const answered = (session: string) =>
        Effect.suspend(() => {
          const one = open.get(session)
          if (one === undefined || one.asking === null) return Effect.void
          one.asking = null
          return one.page === null ? Effect.void : showPage(session, one.page)
        })

      // What a Daive that died left behind, then what this one leaves.
      yield* program.closeAll
      yield* Effect.addFinalizer(() => Effect.andThen(program.closeAll, program.release))

      const batch = (
        session: string,
        commands: ReadonlyArray<Command>,
        observe = false,
      ): Effect.Effect<ReadonlyArray<Reply>, BrowserFailed> =>
        program
          .batch(session, commands, { observe })
          .pipe(Effect.mapError((error: ProgramFailed) => ({ message: error.reason })))

      /** The page read now; a browser that closed itself is blank, and is forgotten. */
      const readNow = (session: string, one: Open, brief = false) =>
        Effect.gen(function* () {
          // Asked first: while a box is open, reading the page hangs.
          const [status] = yield* batch(session, [["dialog", "status"]])
          const dialog = dialogOf(status)
          if (dialog !== null) {
            const last = one.page ?? {
              url: "",
              title: "",
              text: "",
              refs: new Map(),
              dialog: null,
            }
            const page = blocked(last, dialog)
            one.page = page
            one.usedAt = yield* Clock.currentTimeMillis
            yield* showPage(session, page)
            return page
          }
          const page = pageOf(yield* batch(session, readingOf(brief)))
          if (page === null || page.url === BLANK) {
            yield* close(session, "idle")
            return null
          }
          one.page = page
          one.usedAt = yield* Clock.currentTimeMillis
          yield* showPage(session, page)
          return page
        })

      /** Back from the first page lands on the blank one, which reads as a browser that is gone. */
      const notBlank = (session: string, commands: ReadonlyArray<Command>) =>
        commands.some(([name]) => name === "back")
          ? Effect.gen(function* () {
              const [url] = yield* batch(session, [["get", "url"]])
              const at = Schema.decodeUnknownOption(Schema.Struct({ url: Schema.String }))(
                url?.result,
              )
              if (Option.getOrNull(at)?.url === BLANK) yield* batch(session, [["forward"]])
            })
          : Effect.void

      const close = (session: string, why: "idle" | "me" | "crash") =>
        Effect.suspend(() => {
          const one = open.get(session)
          if (one === undefined) return Effect.void
          open.delete(session)
          return batch(session, [["close"]]).pipe(
            Effect.ignore,
            // Claude's calls that waited for me go on, to find no page.
            Effect.andThen(hands.get(session)?.give ?? Effect.void),
            Effect.andThen(show(session, { _tag: "Closed", why, last: one.page?.url ?? null })),
          )
        })

      // A session that is gone takes its browser with it.
      yield* sessions.changes.pipe(
        Stream.runForEach((rows) => {
          const held = new Map(rows.map((row) => [row.id, row]))
          for (const id of hands.keys()) if (!held.has(id)) hands.delete(id)
          return Effect.forEach(
            [...open],
            ([id, one]) => {
              const row = held.get(id)
              if (row === undefined) return close(id, "me")
              if (one.asking === null) return Effect.void
              if (row.waitingFor === null) return one.asking.waited ? answered(id) : Effect.void
              one.asking.waited = true
              return Effect.void
            },
            { discard: true },
          )
        }),
        Effect.forkScoped,
      )

      const handOf = (session: string): Hand => {
        const found = hands.get(session)
        if (found !== undefined) return found
        const hand = makeHand(
          Effect.suspend(() => {
            const page = open.get(session)?.page
            return page == null ? Effect.void : showPage(session, page)
          }),
          scope,
        )
        hands.set(session, hand)
        return hand
      }

      /** Claude's turn: once no hand is mine and no gesture of its own is in flight. */
      const inTurn = <A, E>(session: string, one: Open, effect: Effect.Effect<A, E>) =>
        one.hand.gate.withPermits(1)(
          Effect.suspend(
            (): Effect.Effect<A, E | BrowserFailed> =>
              // Closed while the call waited.
              open.get(session) === one ? effect : Effect.fail({ message: WORDS.noPage }),
          ),
        )

      /** The browser I drive, refused when the hand is not mine. */
      const driven = (session: string) =>
        Effect.suspend(() => {
          const one = open.get(session)
          return one === undefined || !one.hand.mine()
            ? Effect.fail({ message: WORDS.noHand })
            : Effect.succeed(one)
        })

      const entry = (session: string) =>
        Effect.suspend(() => {
          const found = open.get(session)
          if (found !== undefined) return Effect.succeed(found)
          const one: Open = {
            hand: handOf(session),
            port: null,
            page: null,
            allowed: new Set(),
            usedAt: 0,
            asking: null,
          }
          open.set(session, one)
          return Effect.succeed(one)
        })

      /** Its stream of pictures; one that ends by itself is a browser that is gone. */
      const picturesOf = (session: string) =>
        Stream.unwrap(
          Effect.gen(function* () {
            // Only of an open one: the question would start a browser.
            if (!open.has(session)) return Stream.empty
            const [status] = yield* batch(session, [["stream", "status"]])
            const read = yield* Schema.decodeUnknownEffect(StreamStatus)(status?.result)
            const gone = Effect.gen(function* () {
              const one = open.get(session)
              if (one === undefined) return
              const idle = (yield* Clock.currentTimeMillis) - one.usedAt >= IDLE_MS
              yield* close(session, idle ? "idle" : "crash")
            })
            return feed.frames(read.port).pipe(Stream.concat(Stream.drain(Stream.fromEffect(gone))))
          }).pipe(Effect.orElseSucceed(() => Stream.empty)),
        )

      /** The session's browser, started if it has none yet, as far as the panel shows. */
      const starting = (session: string) =>
        Effect.gen(function* () {
          const others = [...open.keys()].filter((id) => id !== session).length
          if (others >= MAX_BROWSERS) return yield* Effect.fail({ message: WORDS.many(others) })
          const one = yield* entry(session)
          if (one.page === null) yield* show(session, { _tag: "Starting" })
          return one
        })

      /** Sends it to `url` and reads the page. */
      const navigate = (session: string, one: Open, url: string) =>
        Effect.gen(function* () {
          const failed = (message: string) =>
            Effect.gen(function* () {
              if (one.page === null) {
                open.delete(session)
                yield* batch(session, [["close"]]).pipe(Effect.ignore)
                yield* show(session, { _tag: "Failed", message })
              } else yield* showPage(session, one.page)
              return yield* Effect.fail({ message })
            })
          const [opened] = yield* batch(session, [["open", url]]).pipe(
            Effect.catch((error) => failed(error.message)),
          )
          if (opened?.success !== true) {
            return yield* failed(opened?.error ?? "The page did not open.")
          }
          const page = yield* readNow(session, one)
          if (page === null) return yield* failed("The page did not open.")
          return page
        })

      return LiveBrowsers.of({
        page: Effect.fn("browser.LiveBrowsers.page")((session: string) =>
          Effect.sync(() => open.get(session)?.page ?? null),
        ),
        read: Effect.fn("browser.LiveBrowsers.read")(function* (session, brief) {
          const one = open.get(session)
          if (one === undefined) return null
          return yield* inTurn(session, one, readNow(session, one, brief))
        }),
        open: Effect.fn("browser.LiveBrowsers.open")(function* (session, url) {
          const one = yield* starting(session)
          return yield* inTurn(session, one, navigate(session, one, url))
        }),
        visit: Effect.fn("browser.LiveBrowsers.visit")(function* (session, url) {
          const one = yield* starting(session)
          const had = one.page !== null
          // While I drive, the gate is mine already.
          yield* one.hand.mine()
            ? navigate(session, one, url)
            : inTurn(session, one, navigate(session, one, url))
          if (had) one.hand.act()
        }),
        look: Effect.fn("browser.LiveBrowsers.look")(function* (session) {
          const one = open.get(session)
          return one === undefined ? null : yield* readNow(session, one)
        }),
        take: Effect.fn("browser.LiveBrowsers.take")(function* (session) {
          const one = open.get(session)
          if (one === undefined) return yield* Effect.fail({ message: WORDS.noPage })
          const [status] = yield* batch(session, [["stream", "status"]])
          one.port =
            Option.getOrNull(Schema.decodeUnknownOption(StreamStatus)(status?.result))?.port ?? null
          yield* one.hand.take
          // Closed while I waited: nothing is left to drive.
          if (open.get(session) !== one) yield* one.hand.give
        }),
        give: Effect.fn("browser.LiveBrowsers.give")(function* (session) {
          yield* hands.get(session)?.give ?? Effect.void
        }),
        input: Effect.fn("browser.LiveBrowsers.input")(function* (session, inputs) {
          const one = yield* driven(session)
          if (one.port === null) return yield* Effect.fail({ message: WORDS.noPage })
          yield* feed.send(one.port, inputs.map(streamMessage))
          one.usedAt = yield* Clock.currentTimeMillis
          if (inputs.some(isAct)) one.hand.act()
          if (inputs.some(mayChange)) {
            // The page takes a moment to answer; the next input reads it again anyway.
            yield* Effect.sleep("250 millis")
            yield* readNow(session, one, true)
          }
        }),
        goTo: Effect.fn("browser.LiveBrowsers.goTo")(function* (session, to) {
          const one = yield* driven(session)
          yield* batch(session, [[to]])
          yield* notBlank(session, [[to]])
          one.hand.act()
          yield* readNow(session, one, true)
        }),
        answer: Effect.fn("browser.LiveBrowsers.answer")(function* (session, accept, text) {
          const one = yield* driven(session)
          yield* batch(session, [
            ["dialog", accept ? "accept" : "dismiss", ...(text === undefined ? [] : [text])],
          ])
          one.hand.act()
          yield* readNow(session, one, true)
        }),
        acted: Effect.fn("browser.LiveBrowsers.acted")((session: string) =>
          Effect.sync(() => hands.get(session)?.acted() ?? false),
        ),
        act: Effect.fn("browser.LiveBrowsers.act")(function* (session, commands, check) {
          const one = open.get(session)
          if (one === undefined) return yield* Effect.fail({ message: WORDS.noPage })
          return yield* inTurn(
            session,
            one,
            Effect.gen(function* () {
              // A box that blocks the page leaves the last reading as what was before it.
              const before = (yield* readNow(session, one)) ?? one.page
              if (before === null) return yield* Effect.fail({ message: WORDS.noPage })
              if (check !== undefined) yield* check(before)
              one.asking = null
              const replies = yield* batch(session, commands, true)
              const failed = replies.find((reply) => !reply.success)
              if (failed !== undefined) {
                return yield* Effect.fail({ message: failed.error ?? "The gesture failed." })
              }
              yield* notBlank(session, commands)
              const page = yield* readNow(session, one)
              if (page === null) return yield* Effect.fail({ message: WORDS.noPage })
              return { before, page, replies }
            }),
          )
        }),
        point: Effect.fn("browser.LiveBrowsers.point")(function* (session, asked) {
          const one = open.get(session)
          if (one === undefined || one.page === null) return
          const { ref, ...words } = asked
          const [reply] =
            ref === null
              ? []
              : yield* inTurn(session, one, batch(session, [["get", "box", `@${ref}`]])).pipe(
                  Effect.orElseSucceed((): ReadonlyArray<Reply> => []),
                )
          const box = Option.getOrNull(Schema.decodeUnknownOption(Box)(reply?.result))
          one.asking = { ...words, box, waited: false }
          yield* showPage(session, one.page)
        }),
        allowed: Effect.fn("browser.LiveBrowsers.allowed")((session: string) =>
          Effect.sync((): ReadonlySet<string> => open.get(session)?.allowed ?? new Set()),
        ),
        allow: Effect.fn("browser.LiveBrowsers.allow")(function* (session, origin) {
          ;(yield* entry(session)).allowed.add(origin)
        }),
        stop: Effect.fn("browser.LiveBrowsers.stop")(function* (session) {
          yield* close(session, "me")
        }),
        watch: (session) =>
          Stream.unwrap(
            Effect.as(
              handOf(session).watched,
              SubscriptionRef.changes(states).pipe(
                Stream.map((all) => all.get(session) ?? CLOSED),
                Stream.changes,
              ),
            ),
          ),
        frames: (session) =>
          SubscriptionRef.changes(states).pipe(
            Stream.map((all) => all.get(session)?._tag === "Live"),
            Stream.changes,
            Stream.switchMap((live) => (live ? picturesOf(session) : Stream.empty)),
          ),
      })
    }),
  )
}
