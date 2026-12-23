/**
 * The tools Claude drives the browser with. Reading is free; acting asks, except on an address
 * that is mine: local, or an origin I trust. Whether a call asks is judged on the page as it is
 * now, and the element is read again just before it is acted on.
 */

import { fenceUntrusted, literal, type OperationPreview } from "@daive/sdk/contracts"
import {
  OperationFailed,
  PluginContext,
  PluginSettings,
  Redactor,
  type SessionCall,
  SessionTools,
} from "@daive/sdk/server"
import { Effect, FileSystem, Layer, Path } from "effect"
import { BrowserMessages } from "../../messages.ts"
import {
  Browser,
  isWebAddress,
  originOf,
  type Place,
  placeOf,
  shownUrl,
} from "../../shared/index.ts"
import type { Command } from "../adapters/AgentBrowser.ts"
import { logOf } from "../domain/log.ts"
import {
  changesOf,
  cut,
  type Element,
  elementWords,
  type Page,
  refOf,
  sameElement,
} from "../domain/page.ts"
import { type BrowserFailed, LiveBrowsers } from "./LiveBrowsers.ts"
import { WORDS } from "./words.ts"

/** What I said yes to, or was about to be asked: the gesture goes to this and nothing else. */
interface Seen {
  readonly origin: string | null
  readonly element: Element | null
}

type Text = OperationPreview["label"]

const refusal = (message: string) =>
  new OperationFailed({ reason: message, message: literal(message) })

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* SessionTools
    const browsers = yield* LiveBrowsers
    const redactor = yield* Redactor
    const context = yield* PluginContext
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    /** By call: kept from its card to its handler. */
    const seen = new Map<string, Seen>()
    const settings = yield* PluginSettings
    /** My trusted sites, as I set them now. */
    const trusted = settings.read(Browser.settings).pipe(Effect.map((read) => read.trusted))

    const at = (url: string) => Effect.map(trusted, (list): Place => placeOf(url, list))
    /** An address that is mine: nothing done there asks. A dry run holds what a trusted site gets. */
    const free = (url: string, call: SessionCall) =>
      Effect.map(
        at(url),
        (place) => place === "local" || (place === "trusted" && !call.session.grant.shadow),
      )

    const fenced = (text: string) =>
      Effect.map(redactor.scrub(text), (clean) => fenceUntrusted(cut(clean), "outside"))

    /** A page as Claude reads it (`text`, else its whole text); one not mine marks the session. */
    const answer = (page: Page, call: SessionCall, text = page.text) =>
      Effect.gen(function* () {
        if ((yield* at(page.url)) === "outside" && call.markOutside !== undefined) {
          yield* call.markOutside
        }
        const acted = yield* browsers.acted(call.session.id)
        return {
          page: { url: shownUrl(page.url), title: yield* fenced(page.title) },
          text: yield* fenced(text),
          // Never what I did nor typed: only that the page is not as Claude left it.
          meanwhile: acted ? "The person acted on the page meanwhile." : null,
        }
      })

    const keyOf = (call: SessionCall, args: object) =>
      `${call.session.id}:${call.toolUse ?? JSON.stringify(args)}`

    /** The page read again, `null` without one; a browser that fails refuses the call. */
    const current = (call: SessionCall) =>
      browsers
        .read(call.session.id)
        .pipe(Effect.mapError((error: BrowserFailed) => refusal(error.message)))

    /** Whether a gesture on the open page asks. No page: it does not, its handler says so. */
    const asksOnPage = (_: unknown, call: SessionCall) =>
      Effect.gen(function* () {
        const page = yield* current(call)
        return page === null ? false : !(yield* free(page.url, call))
      })

    const card = (
      operation: string,
      label: Text,
      page: Page,
      text: string | null,
      facts: OperationPreview["facts"],
    ): OperationPreview => ({
      operation: `browser.${operation}`,
      label,
      target: null,
      text,
      facts: [
        { label: BrowserMessages.text("card.page"), value: shownUrl(page.url) },
        ...facts,
        {
          label: BrowserMessages.text("card.where"),
          value: "What happens there cannot be undone by Daive",
        },
      ],
    })

    /** The card of a gesture, on the element `ref` when it has one. */
    const gesture =
      <A extends object>(spec: {
        readonly operation: string
        readonly label: Text
        readonly ref?: (args: A) => string
        readonly words?: (args: A) => string
        readonly text?: (args: A) => string | null
      }) =>
      (args: A, call: SessionCall) =>
        Effect.gen(function* () {
          const page = yield* browsers.page(call.session.id)
          if (page === null) return yield* Effect.fail(refusal(WORDS.noPage))
          const ref = spec.ref === undefined ? null : refOf(spec.ref(args))
          const element = ref === null ? null : (page.refs.get(ref) ?? null)
          if (ref !== null && element === null) {
            return yield* Effect.fail(refusal(WORDS.gone(ref)))
          }
          seen.set(keyOf(call, args), { origin: originOf(page.url), element })
          yield* browsers.point(call.session.id, {
            label: spec.label,
            element: element === null ? "" : elementWords(element),
            ref,
          })
          const words = spec.words?.(args) ?? ""
          return card(spec.operation, spec.label, page, spec.text?.(args) ?? null, [
            ...(element === null
              ? []
              : [{ label: BrowserMessages.text("card.element"), value: elementWords(element) }]),
            ...(element === null || words === "" || words === element.name
              ? []
              : [{ label: BrowserMessages.text("card.called"), value: words }]),
          ])
        })

    /**
     * The gesture itself: on a page of mine, or on the one I said yes to, the element it was said
     * for still there under the same name.
     */
    const act = <A extends object>(
      args: A,
      call: SessionCall,
      ref: string | null,
      commands: ReadonlyArray<Command>,
    ) =>
      Effect.gen(function* () {
        const key = keyOf(call, args)
        const approved = seen.get(key)
        seen.delete(key)
        const known = (yield* browsers.page(call.session.id))?.refs.get(ref ?? "") ?? null
        const { before, page } = yield* browsers.act(call.session.id, commands, (now) =>
          Effect.gen(function* () {
            const element = ref === null ? null : (now.refs.get(ref) ?? null)
            if (ref !== null && element === null) {
              return yield* Effect.fail({ message: WORDS.gone(ref) })
            }
            const expected = call.asked === true ? (approved?.element ?? null) : known
            const moved = element !== null && expected !== null && !sameElement(element, expected)
            // Without my yes it goes only to an address of mine; with it, to the one I saw.
            const elsewhere =
              call.asked === true
                ? approved === undefined || originOf(now.url) !== approved.origin
                : !(yield* free(now.url, call))
            if (moved || elsewhere) return yield* Effect.fail({ message: WORDS.changed })
          }),
        )
        return yield* answer(page, call, changesOf(before, page))
      })

    /** A gesture that needs no yes of mine, and what it changed. */
    const move = (call: SessionCall, commands: ReadonlyArray<Command>) =>
      Effect.gen(function* () {
        const { before, page } = yield* browsers.act(call.session.id, commands)
        return yield* answer(page, call, changesOf(before, page))
      })

    const asking = <A>(
      preview: (args: A, call: SessionCall) => Effect.Effect<OperationPreview, OperationFailed>,
      allow: Text,
    ) => ({
      acts: true,
      when: asksOnPage,
      preview,
      allow,
      deny: BrowserMessages.text("card.no"),
    })

    const reading = { everywhere: true, offered: true } as const

    yield* tools.register(Browser.tools.open, {
      ...reading,
      label: BrowserMessages.text("tool.open"),
      // Reading is free, but an address carries what Claude knows: after text written by others,
      // a new origin outside asks.
      confirm: {
        acts: true,
        when: ({ url }, call) =>
          Effect.gen(function* () {
            if (!isWebAddress(url)) return yield* Effect.fail(refusal(WORDS.notWeb))
            if ((yield* free(url, call)) || !call.session.readOutside) return false
            const origin = originOf(url)
            return origin === null || !(yield* browsers.allowed(call.session.id)).has(origin)
          }),
        preview: ({ url }) =>
          Effect.succeed({
            operation: "browser.open",
            label: BrowserMessages.text("card.open"),
            target: null,
            text: url,
            facts: [
              {
                label: BrowserMessages.text("card.carry"),
                value: "An address can carry what it knows",
              },
            ],
          }),
        allow: BrowserMessages.text("card.yesOpen"),
        deny: BrowserMessages.text("card.no"),
      },
      handler: ({ url }, call) =>
        Effect.gen(function* () {
          if (!isWebAddress(url)) return yield* Effect.fail({ message: WORDS.notWeb })
          const origin = originOf(url)
          if (call.asked === true && origin !== null) {
            yield* browsers.allow(call.session.id, origin)
          }
          const page = yield* browsers.open(call.session.id, url)
          return yield* answer(page, call)
        }),
    })

    /** The open page read again. */
    const read = (call: SessionCall, brief: boolean) =>
      Effect.gen(function* () {
        const page = yield* browsers.read(call.session.id, brief)
        if (page === null) return yield* Effect.fail({ message: WORDS.noPage })
        return yield* answer(page, call)
      })

    yield* tools.register(Browser.tools.snapshot, {
      ...reading,
      label: BrowserMessages.text("tool.snapshot"),
      handler: ({ all }, call) => read(call, all !== true),
    })

    yield* tools.register(Browser.tools.wait, {
      ...reading,
      label: BrowserMessages.text("tool.wait"),
      handler: ({ text, seconds }, call) =>
        move(call, [
          text === undefined
            ? ["wait", String(Math.min(Math.max(seconds ?? 2, 0), 25) * 1000)]
            : ["wait", "--text", text],
        ]),
    })

    yield* tools.register(Browser.tools.scroll, {
      ...reading,
      label: BrowserMessages.text("tool.scroll"),
      handler: ({ by }, call) =>
        move(call, [["scroll", by < 0 ? "up" : "down", String(Math.abs(by))]]),
    })

    yield* tools.register(Browser.tools.screenshot, {
      ...reading,
      label: BrowserMessages.text("tool.screenshot"),
      handler: (_, call) =>
        Effect.gen(function* () {
          const folder = path.join(context.dataDirectory, "browsers", call.session.id)
          yield* fs.makeDirectory(folder, { recursive: true }).pipe(Effect.ignore)
          const file = path.join(folder, `${call.toolUse ?? "page"}.jpg`)
          yield* browsers.act(call.session.id, [["screenshot", file]])
          return { image: file }
        }),
    })

    yield* tools.register(Browser.tools.log, {
      ...reading,
      label: BrowserMessages.text("tool.log"),
      handler: (_, call) =>
        Effect.gen(function* () {
          const { replies, page } = yield* browsers.act(call.session.id, [
            ["console"],
            ["errors"],
            ["network", "requests"],
          ])
          if ((yield* at(page.url)) === "outside" && call.markOutside !== undefined) {
            yield* call.markOutside
          }
          const [consoleReply, errors, network] = replies
          return {
            log: yield* fenced(logOf(consoleReply?.result, errors?.result, network?.result)),
          }
        }),
    })

    yield* tools.register(Browser.tools.go, {
      ...reading,
      label: BrowserMessages.text("tool.go"),
      // Reloading a page outside may send its form again.
      confirm: {
        ...asking(
          gesture<{ readonly to: string }>({
            operation: "go",
            label: BrowserMessages.text("card.reload"),
          }),
          BrowserMessages.text("card.yesDo"),
        ),
        when: ({ to }, call) => (to === "reload" ? asksOnPage(to, call) : Effect.succeed(false)),
      },
      handler: (args, call) =>
        args.to === "reload" ? act(args, call, null, [["reload"]]) : move(call, [[args.to]]),
    })

    yield* tools.register(Browser.tools.click, {
      ...reading,
      label: BrowserMessages.text("tool.click"),
      confirm: asking(
        gesture<{ readonly ref: string; readonly element: string }>({
          operation: "click",
          label: BrowserMessages.text("card.click"),
          ref: (args) => args.ref,
          words: (args) => args.element,
        }),
        BrowserMessages.text("card.yesClick"),
      ),
      handler: (args, call) =>
        act(args, call, refOf(args.ref), [
          [args.twice === true ? "dblclick" : "click", `@${refOf(args.ref)}`],
        ]),
    })

    yield* tools.register(Browser.tools.fill, {
      ...reading,
      label: BrowserMessages.text("tool.fill"),
      confirm: asking(
        gesture<{ readonly ref: string; readonly element: string; readonly text: string }>({
          operation: "fill",
          label: BrowserMessages.text("card.fill"),
          ref: (args) => args.ref,
          words: (args) => args.element,
          text: (args) => args.text,
        }),
        BrowserMessages.text("card.yesType"),
      ),
      handler: (args, call) =>
        act(args, call, refOf(args.ref), [["fill", `@${refOf(args.ref)}`, args.text]]),
    })

    yield* tools.register(Browser.tools.choose, {
      ...reading,
      label: BrowserMessages.text("tool.choose"),
      confirm: asking(
        gesture<{
          readonly ref: string
          readonly element: string
          readonly values?: ReadonlyArray<string>
          readonly checked?: boolean
        }>({
          operation: "choose",
          label: BrowserMessages.text("card.choose"),
          ref: (args) => args.ref,
          words: (args) => args.element,
          text: (args) =>
            args.values?.join(", ") ?? (args.checked === false ? "Unchecked" : "Checked"),
        }),
        BrowserMessages.text("card.yesDo"),
      ),
      handler: (args, call) => {
        const ref = `@${refOf(args.ref)}`
        return act(args, call, refOf(args.ref), [
          args.values === undefined
            ? [args.checked === false ? "uncheck" : "check", ref]
            : ["select", ref, ...args.values],
        ])
      },
    })

    yield* tools.register(Browser.tools.press, {
      ...reading,
      label: BrowserMessages.text("tool.press"),
      confirm: asking(
        gesture<{ readonly key: string }>({
          operation: "press",
          label: BrowserMessages.text("card.press"),
          text: (args) => args.key,
        }),
        BrowserMessages.text("card.yesDo"),
      ),
      handler: (args, call) => act(args, call, null, [["press", args.key]]),
    })

    yield* tools.register(Browser.tools.dialog, {
      ...reading,
      label: BrowserMessages.text("tool.dialog"),
      // The box blocks the page: it is judged on the page last read.
      confirm: {
        acts: true,
        when: (_, call) =>
          Effect.gen(function* () {
            const page = yield* browsers.page(call.session.id)
            return page === null ? false : !(yield* free(page.url, call))
          }),
        preview: (args, call) =>
          Effect.gen(function* () {
            const page = yield* browsers.page(call.session.id)
            if (page === null) return yield* Effect.fail(refusal(WORDS.noPage))
            return card("dialog", BrowserMessages.text("card.dialog"), page, args.text ?? null, [
              {
                label: BrowserMessages.text("card.answer"),
                value: args.accept ? "Accept" : "Dismiss",
              },
            ])
          }),
        allow: BrowserMessages.text("card.yesDo"),
        deny: BrowserMessages.text("card.no"),
      },
      handler: ({ accept, text }, call) =>
        Effect.gen(function* () {
          const page = yield* browsers.page(call.session.id)
          if (page === null) return yield* Effect.fail({ message: WORDS.noPage })
          if (call.asked !== true && !(yield* free(page.url, call))) {
            return yield* Effect.fail({ message: WORDS.changed })
          }
          return yield* move(call, [
            ["dialog", accept ? "accept" : "dismiss", ...(text === undefined ? [] : [text])],
          ])
        }),
    })
  }),
)
