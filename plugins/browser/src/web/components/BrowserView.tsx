/**
 * A session's browser: the bar (its address, where it is, stop), then the page as a picture or as
 * the text Claude reads. The same beside the conversation and in a full page.
 */

import type { Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  InlineNotice,
  Input,
  SegmentedControl,
  Skeleton,
  TwoStepButton,
} from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowLeft,
  ArrowRight,
  CircleX,
  Globe,
  Laptop,
  Moon,
  Power,
  RotateCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { BrowserMessages } from "../../messages.ts"
import type { BrowserState, Place } from "../../shared/index.ts"
import {
  browserAtom,
  dialogAtom,
  giveAtom,
  goToAtom,
  openAddressAtom,
  stopAtom,
  takeAtom,
  textAtom,
} from "../data/browser.ts"
import { DialogBox, HandBar } from "./Hand.tsx"
import { LivePage } from "./LivePage.tsx"

/** Told by its icon and its word, never by its color alone. */
const PLACES = {
  local: { icon: Laptop, tone: "neutral", label: "place.local" },
  trusted: { icon: ShieldCheck, tone: "neutral", label: "place.trusted" },
  outside: { icon: TriangleAlert, tone: "warning", label: "place.outside" },
} as const

const PlaceBadge = ({ place }: { readonly place: Place }) => {
  const t = useT(BrowserMessages)
  const { icon, tone, label } = PLACES[place]
  return (
    <Badge tone={tone} icon={icon}>
      {t(label)}
    </Badge>
  )
}

const AsText = ({ session, url }: { readonly session: string; readonly url: string }) => {
  const t = useT(BrowserMessages)
  const text = useAtomValue(textAtom(`${session}\n${url}`))
  if (AsyncResult.isFailure(text)) return <ErrorState title={t("state.unread")} size="section" />
  if (!AsyncResult.isSuccess(text)) return <Skeleton className="m-3 h-40" />
  if (text.value.text === "") return <EmptyState size="section" title={t("state.noText")} />
  return (
    <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap p-3 font-mono text-small">
      {text.value.text}
    </pre>
  )
}

const Live = ({
  session,
  state,
  onToggleHand,
  onAnswer,
}: {
  readonly session: string
  readonly state: Extract<BrowserState, { _tag: "Live" }>
  readonly onToggleHand: () => void
  readonly onAnswer: (accept: boolean, text?: string) => void
}) => {
  const t = useT(BrowserMessages)
  const [view, setView] = useState<"page" | "text">("page")
  const mine = state.hand === "me"
  return (
    <>
      <HandBar mine={mine} asking={state.asking} onToggle={onToggleHand} />
      {state.dialog === null ? null : (
        <DialogBox dialog={state.dialog} mine={mine} onAnswer={onAnswer} />
      )}
      {view === "page" ? (
        <LivePage
          session={session}
          title={state.title}
          asking={state.asking}
          driving={mine && state.dialog === null}
        />
      ) : (
        <AsText session={session} url={state.url} />
      )}
      <div className="flex shrink-0 justify-end border-t border-default px-3 py-1.5">
        <SegmentedControl
          size="sm"
          aria-label={t("view.label")}
          value={view}
          onChange={setView}
          options={[
            { value: "page", label: t("view.page") },
            { value: "text", label: t("view.text") },
          ]}
        />
      </div>
    </>
  )
}

/** The ways back, forward and again: mine to use while I drive. */
const WAYS = [
  { to: "back", icon: ArrowLeft, label: "nav.back" },
  { to: "forward", icon: ArrowRight, label: "nav.forward" },
  { to: "reload", icon: RotateCw, label: "nav.reload" },
] as const

/** A key pressed where nothing is typed. */
const isShortcut = (event: KeyboardEvent) =>
  event.code === "KeyT" &&
  !event.altKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)

export const BrowserView = ({
  session,
  actions,
}: {
  readonly session: string
  /** What its place adds to the bar: full page, back, close. */
  readonly actions: ReactNode
}) => {
  const t = useT(BrowserMessages)
  const render = useText()
  const result = useAtomValue(browserAtom(session))
  const state = AsyncResult.isSuccess(result) ? result.value : null
  const open = useAtomSet(openAddressAtom, { mode: "promiseExit" })
  const stop = useAtomSet(stopAtom)
  const take = useAtomSet(takeAtom, { mode: "promiseExit" })
  const give = useAtomSet(giveAtom, { mode: "promiseExit" })
  const goTo = useAtomSet(goToAtom, { mode: "promiseExit" })
  const answerDialog = useAtomSet(dialogAtom, { mode: "promiseExit" })
  const mine = state?._tag === "Live" && state.hand === "me"
  const url = state?._tag === "Live" ? state.url : ""
  const [typed, setTyped] = useState(url)
  const [refusal, setRefusal] = useState<Text | null>(null)

  // The bar follows the page; what I type stays until it moves.
  useEffect(() => setTyped(url), [url])

  const tell = (asked: Promise<Parameters<typeof failureTextOf>[0]>) =>
    void asked.then((exit) => setRefusal(failureTextOf(exit)))
  const go = (address: string) => tell(open({ payload: { session, address } }))
  const toggleHand = () => tell((mine ? give : take)({ payload: { session } }))

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a key of the panel, never of a control
    <div
      className="flex h-full min-h-0 flex-col"
      onKeyDown={(event) => {
        if (state?._tag !== "Live" || !isShortcut(event.nativeEvent)) return
        event.preventDefault()
        toggleHand()
      }}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-default px-3">
        {mine ? (
          <span className="flex shrink-0 items-center gap-0.5">
            {WAYS.map(({ to, icon, label }) => (
              <IconButton
                key={to}
                size="sm"
                icon={icon}
                label={t(label)}
                onClick={() => tell(goTo({ payload: { session, to } }))}
              />
            ))}
          </span>
        ) : null}
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed.trim() !== "") go(typed)
          }}
        >
          <Input
            size="sm"
            aria-label={t("address.label")}
            placeholder={t("address.placeholder")}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            spellCheck={false}
          />
        </form>
        {state?._tag === "Live" ? <PlaceBadge place={state.place} /> : null}
        <span className="flex shrink-0 items-center gap-0.5">
          {state?._tag === "Live" ? (
            <TwoStepButton
              size="sm"
              iconOnly
              icon={Power}
              label={t("side.stop")}
              confirmLabel={t("side.stop")}
              onConfirm={() => stop({ payload: { session } })}
            />
          ) : null}
          {actions}
        </span>
      </div>
      {refusal === null ? null : <InlineNotice>{render(refusal)}</InlineNotice>}
      {state === null || state._tag === "Starting" ? (
        <div role="status" className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          <span className="text-small text-secondary">{t("state.starting")}</span>
          <Skeleton className="min-h-48 flex-1" />
        </div>
      ) : state._tag === "Live" ? (
        <Live
          session={session}
          state={state}
          onToggleHand={toggleHand}
          onAnswer={(accept, text) =>
            tell(
              answerDialog({
                payload: { session, accept, ...(text === undefined ? {} : { text }) },
              }),
            )
          }
        />
      ) : state._tag === "Failed" ? (
        <ErrorState title={t("state.failed")} message={state.message} size="section" />
      ) : (
        <EmptyState
          size="section"
          icon={state.why === "crash" ? CircleX : state.why === "idle" ? Moon : Globe}
          title={
            state.why === "crash"
              ? t("state.crash")
              : state.why === "idle"
                ? t("state.idle")
                : t("state.none")
          }
          primary={
            state.last === null ? undefined : (
              <Button onClick={() => go(state.last ?? "")}>
                {t("state.again", { address: state.last })}
              </Button>
            )
          }
        />
      )}
    </div>
  )
}
