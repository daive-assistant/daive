import type { Session, Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, IconButton, useNow } from "@daive/sdk/ui"
import { Countdown, eventKindsValueAtom, failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Hourglass, Moon, Pause, TriangleAlert, X } from "lucide-react"
import type { ReactNode } from "react"
import { cancelSleepAtom, wakeSessionAtom } from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { type SleepStrip as Strip, sleepActionsOf, sleepStripOf } from "../../model/sleepModel.ts"

/** The words of an event by its name: its kind's label, else its name. */
export const useEventLabel = (): ((name: string) => string) => {
  const kinds = useAtomValue(eventKindsValueAtom)
  const text = useText()
  return (name) => {
    const kind = kinds?.find((one) => one.name === name)
    return kind === undefined ? name : text(kind.label)
  }
}

/** What it waits for, in words: "Pipeline finished on team/api!42", or the event alone. */
export const useSleepWhat = (): ((event: string, about: string | null) => string) => {
  const t = useT(SessionsWebMessages)
  const label = useEventLabel()
  return (event, about) =>
    about === null ? label(event) : t("sleepEventOn", { event: label(event), about })
}

/** The icon and the tone of each state: never told by its color alone, the words say it. */
const iconOf = (strip: Strip) => {
  switch (strip.kind) {
    case "armed":
    case "asleep":
    case "waking":
      return <Moon aria-hidden className="size-3.5 shrink-0 text-secondary" />
    case "place":
      return <Hourglass aria-hidden className="size-3.5 shrink-0 text-secondary" />
    case "paused":
      return <Pause aria-hidden className="size-3.5 shrink-0 text-secondary" />
    case "lost":
    case "overslept":
      return <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warning" />
  }
}

/** The sentence of a state; the countdown, where it has one, redraws alone. */
const Words = ({ strip }: { readonly strip: Strip }) => {
  const t = useT(SessionsWebMessages)
  const what = useSleepWhat()
  const label = useEventLabel()
  const now = useNow()
  switch (strip.kind) {
    case "armed":
      return (
        <>
          {strip.event === null
            ? t("sleepArmedTime", { time: strip.deadline })
            : t("sleepArmed", { what: what(strip.event, strip.about), time: strip.deadline })}
        </>
      )
    case "asleep":
      return (
        <>
          {strip.event === null
            ? t("sleepUntilTime", { time: strip.deadline })
            : t("sleepUntilEvent", { what: what(strip.event, strip.about) })}{" "}
          <Countdown at={strip.deadline} />
        </>
      )
    case "lost":
      return (
        <>
          {t("sleepLost", {
            event: label(strip.event),
            plugin: strip.plugin,
            time: strip.deadline,
          })}
        </>
      )
    case "waking":
      return <>{t("sleepWaking")}</>
    case "place":
      return <>{t("sleepHeldPlace")}</>
    case "paused":
      return <>{t("sleepHeldPaused")}</>
    case "overslept":
      return <>{t("sleepOverslept", { at: strip.deadline, now })}</>
  }
}

/**
 * The band above the composer of a session Claude put to sleep (`sleepStripOf`): what it waits
 * for and in how long, why a due one has not started, and Wake now, Cancel the wake-up (×) or
 * Discard. A status: it tells its changes of state, never its countdown. Wake now is mine: it
 * takes my place, held neither by the reserve nor by the pause. Nothing when Claude does not sleep.
 */
export const SleepStrip = ({
  session,
  onRefused,
}: {
  readonly session: Pick<Session, "id" | "sleep">
  /** Why the server refused an action of the band, told above the composer. */
  readonly onRefused: (why: Text | null) => void
}) => {
  const t = useT(SessionsWebMessages)
  const wake = useAtomSet(wakeSessionAtom, { mode: "promiseExit" })
  const cancel = useAtomSet(cancelSleepAtom, { mode: "promiseExit" })
  const strip = sleepStripOf(session)
  if (strip === null) return null
  const id = session.id
  const actions: Record<"wake" | "cancel" | "discard", ReactNode> = {
    wake: (
      <Button
        key="wake"
        size="sm"
        variant="ghost"
        onClick={async () => onRefused(failureTextOf(await wake({ payload: { id } })))}
      >
        {t("wakeNow")}
      </Button>
    ),
    cancel:
      strip.kind === "armed" ? (
        <Button
          key="cancel"
          size="sm"
          variant="ghost"
          onClick={async () => onRefused(failureTextOf(await cancel({ payload: { id } })))}
        >
          {t("cancelSleep")}
        </Button>
      ) : (
        <IconButton
          key="cancel"
          size="sm"
          icon={X}
          label={t("cancelWake")}
          onClick={async () => onRefused(failureTextOf(await cancel({ payload: { id } })))}
        />
      ),
    discard: (
      <Button
        key="discard"
        size="sm"
        variant="ghost"
        onClick={async () => onRefused(failureTextOf(await cancel({ payload: { id } })))}
      >
        {t("discardSleep")}
      </Button>
    ),
  }
  return (
    <section
      aria-label={t("sleepStrip")}
      data-sleep={strip.kind}
      className="flex shrink-0 justify-center px-4 pt-2 *:w-full *:max-w-3xl"
    >
      <div className="flex min-w-0 items-center gap-2 rounded-lg bg-sunken/60 py-1 pr-1 pl-2.5 text-small text-secondary">
        {iconOf(strip)}
        <p role="status" className="min-w-0 flex-1">
          <Words strip={strip} />
        </p>
        {sleepActionsOf(strip).map((action) => actions[action])}
      </div>
    </section>
  )
}
