import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Predicate } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { Hand, Zap } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  type OfferSight,
  offerSeenOf,
  type SessionListen,
  type Subject,
  subjectKey,
  type Text,
} from "../contracts/index.ts"
import { TextView, useT, useText } from "../i18n/react.tsx"
import { Button, PreviewCard, SegmentedControl, Skeleton, toast } from "../ui/index.ts"
import { catalogValueAtom } from "./catalog.ts"
import { causeTextOf, DaiveClient } from "./client.ts"
import { eventKindsValueAtom } from "./events.ts"
import { SdkWebMessages } from "./messages.ts"

/** The key of `offerStandingAtom`: the listener and the listen, as JSON. */
const keyOf = (listener: Subject, listen: SessionListen): string =>
  JSON.stringify({ listener, listen })

/** Where the offer of one listen stands, as the core judges it (`ListOfferStandings`). */
const offerStandingAtom = Atom.family((key: string) => {
  const { listener, listen } = JSON.parse(key) as {
    readonly listener: Subject
    readonly listen: SessionListen
  }
  return DaiveClient.query("ListOfferStandings", { listener, listens: [listen] })
})

/** My yes to an offer starting alone, on what I saw: only `OfferAloneSwitch` sends it. */
const allowOfferAloneAtom = DaiveClient.mutation("AllowOfferAlone")
/** The offer asks me first again. */
const askOfferFirstAtom = DaiveClient.mutation("AskOfferFirst")

type Start = "ask" | "alone"

/** The words of what my yes would allow, read from the catalog and the kinds of event. */
const useSightWords = (sight: OfferSight | null) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const kinds = useAtomValue(eventKindsValueAtom)
  if (sight === null) return null
  const labelOf = (subject: Subject) => {
    const found = catalog?.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    return found === undefined ? subject.name : text(found.label)
  }
  const kind = kinds?.find((one) => one.name === sight.on)
  const entity =
    kind?.entity === undefined
      ? undefined
      : catalog?.targetKinds.find((one) => one.kind === kind.entity)
  return {
    event: kind === undefined ? sight.on : text(kind.label),
    kind: entity === undefined ? t("offer.target") : text(entity.label).toLowerCase(),
    listener: labelOf(sight.listener),
    label: labelOf(sight.offered),
  }
}

export interface OfferAloneSwitchProps {
  /** The action that listens: the agent whose subscription it is. */
  readonly listener: Subject
  /** The subscription as its sessions would listen to it. */
  readonly listen: SessionListen
}

/**
 * Whether Claude may start the agent a subscription offers without a card, said by me: « Claude
 * asks me » or « Claude runs it alone ». Choosing alone opens its confirmation, drawn from what the
 * core would approve (`OfferSight`): my yes carries the fingerprint of that very sight
 * (`offerSeenOf`), checked by the core and kept on this machine, never in the file. A plugin never
 * says it, nor sends it itself. Once what I allowed changes (the text, the filter, the agent it
 * offers), it says so and asks me again. `Mod+Enter` lets it, `Escape` cancels.
 */
export const OfferAloneSwitch = ({ listener, listen }: OfferAloneSwitchProps) => {
  const t = useT(SdkWebMessages)
  const atom = offerStandingAtom(keyOf(listener, listen))
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const allow = useAtomSet(allowOfferAloneAtom, { mode: "promiseExit" })
  const ask = useAtomSet(askOfferFirstAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState<Start | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [refused, setRefused] = useState<Text | null>(null)
  const view = AsyncResult.isSuccess(result) ? (result.value[0] ?? null) : null
  const sight = view?.sight ?? null
  const words = useSightWords(sight)
  const letIt = useRef<HTMLButtonElement & HTMLAnchorElement>(null)
  useEffect(() => {
    if (confirming) letIt.current?.focus()
  }, [confirming])

  if (AsyncResult.isInitial(result)) return <Skeleton className="h-7 w-72" />
  if (AsyncResult.isFailure(result) && view === null) {
    return (
      <p role="alert" className="flex items-center gap-2 text-small text-danger">
        {t("offer.loadFailed")}
        <Button size="sm" variant="ghost" onClick={refresh}>
          {t("retry")}
        </Button>
      </p>
    )
  }
  if (view === null) return null
  const now: Start = view.standing === "alone" ? "alone" : "ask"
  const chosen: Start = pending ?? (confirming ? "alone" : now)

  const settle = async (exit: Exit.Exit<unknown, unknown>) => {
    setPending(null)
    refresh()
    if (Exit.isSuccess(exit)) return
    if (Predicate.isTagged(Cause.squash(exit.cause), "Refused")) setRefused(causeTextOf(exit.cause))
    else toast({ tone: "danger", title: t("offer.failed") })
  }
  const askFirst = async () => {
    setConfirming(false)
    setRefused(null)
    if (now === "ask") return
    setPending("ask")
    await settle(await ask({ payload: { listener, id: listen.id } }))
  }
  const letAlone = async () => {
    if (sight === null || pending !== null) return
    setConfirming(false)
    setRefused(null)
    setPending("alone")
    await settle(await allow({ payload: { listener, listen, seen: offerSeenOf(sight) } }))
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<Start>
          size="sm"
          aria-label={t("offer.label")}
          value={chosen}
          onChange={(next) => {
            if (pending !== null) return
            if (next === "ask") void askFirst()
            else if (now !== "alone" && sight !== null) setConfirming(true)
          }}
          options={[
            { value: "ask", label: t("offer.ask"), icon: Hand },
            {
              value: "alone",
              label: t("offer.alone"),
              icon: Zap,
              disabled: sight === null,
              ...(sight === null ? { hint: t("offer.unknown") } : {}),
            },
          ]}
        />
        {now === "alone" && !confirming ? (
          <span className="text-small text-secondary">{t("offer.here")}</span>
        ) : null}
      </div>
      {view.standing === "changed" ? (
        <p className="text-small text-warning">{t("offer.changed")}</p>
      ) : view.standing === "unknown" ? (
        <p className="text-small text-secondary">{t("offer.unknown")}</p>
      ) : null}
      {refused === null ? null : (
        <p role="alert" className="text-small text-danger">
          <TextView text={refused} />
        </p>
      )}
      {confirming && words !== null ? (
        <div
          role="dialog"
          aria-label={t("offer.confirmTitle", { label: words.label })}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault()
              setConfirming(false)
            } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              void letAlone()
            }
          }}
        >
          <PreviewCard title={t("offer.confirmTitle", { label: words.label })} icon={Zap}>
            <div className="flex flex-col gap-3 text-body text-secondary">
              <p>{t("offer.confirm", words)}</p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex-1 text-small text-tertiary">{t("offer.kept")}</span>
                <Button size="sm" variant="secondary" onClick={() => setConfirming(false)}>
                  {t("offer.cancel")}
                </Button>
                <Button
                  ref={letIt}
                  size="sm"
                  variant="primary"
                  shortcut="Mod+Enter"
                  showShortcut
                  onClick={() => void letAlone()}
                >
                  {t("offer.let")}
                </Button>
              </div>
            </div>
          </PreviewCard>
        </div>
      ) : null}
    </div>
  )
}
