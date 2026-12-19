import { inertNoteOf, SLEEP_ARMED_ANSWER, SleepUntilParameters } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { Schema } from "effect"
import { ChevronDown, ChevronRight, Moon, Sun } from "lucide-react"
import { useId, useState } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import type { ToolItem } from "../../model/conversationModel.ts"
import { wakeWhyOf } from "../../model/sleepModel.ts"
import { useSleepWhat } from "../session/Strips.tsx"
import { LAZY_BLOCK } from "./Messages.tsx"

const decodeCall = Schema.decodeUnknownOption(SleepUntilParameters)

const CARD = `flex flex-col gap-0.5 rounded-lg border border-default bg-raised px-3 py-2 text-small ${LAZY_BLOCK}`

/**
 * The drawing of Claude's call of `sleep_until`: when it fell asleep, until what or when, and its
 * note. It stays in the conversation, so after a restart too. A call it was refused (it already
 * happened, tasks still run) says it did not fall asleep, with what Claude read.
 */
export const SleepCallCard = ({ item }: { readonly item: ToolItem }) => {
  const t = useT(SessionsWebMessages)
  const what = useSleepWhat()
  const call = decodeCall(item.use.input)
  const input = call._tag === "Some" ? call.value : null
  const result = item.result
  const armed = result !== null && !result.isError && result.text.startsWith(SLEEP_ARMED_ANSWER)
  const refused = result !== null && !armed
  const deadline = input === null || item.at === undefined ? null : item.at + input.minutes * 60_000
  const event = input?.event ?? null
  const until =
    input === null
      ? null
      : deadline === null
        ? event === null
          ? t("sleepCardFor", { minutes: input.minutes })
          : t("sleepCardUntilFor", {
              what: what(event, input.about ?? null),
              minutes: input.minutes,
            })
        : event === null
          ? t("sleepCardUntilTime", { time: deadline })
          : t("sleepCardUntil", { what: what(event, input.about ?? null), time: deadline })
  const note = input === null ? "" : inertNoteOf(input.note)
  return (
    <section aria-label={t("sleepCard")} data-seq={item.seq} className={CARD}>
      <p className="flex items-center gap-2 font-medium text-primary">
        <Moon aria-hidden className="size-3.5 shrink-0 text-secondary" />
        {refused
          ? t("sleepDidNot")
          : item.at === undefined
            ? t("fellAsleep")
            : t("fellAsleepAt", { time: item.at })}
      </p>
      {refused ? (
        <p className="pl-5.5 whitespace-pre-wrap text-secondary">{result?.text}</p>
      ) : (
        <>
          {until === null ? null : <p className="pl-5.5 text-secondary">{until}</p>}
          {note === "" ? null : (
            <p className="line-clamp-3 pl-5.5 text-secondary">{t("sleepCardNote", { note })}</p>
          )}
        </>
      )}
    </section>
  )
}

/**
 * The drawing of the message a session woke up with: when, after how long, in my default mode
 * when its turn was lowered to it, and why; then « Show » unfolds the exact text Claude received.
 */
export const WakeCard = ({
  text,
  at,
  sleptAt,
  lowered,
}: {
  readonly text: string
  readonly at: number | undefined
  /** When Claude fell asleep, if known: « after 12 minutes ». */
  readonly sleptAt?: number | undefined
  /** Its turn opened in my default mode, below the session's: « in default mode ». */
  readonly lowered?: boolean | undefined
}) => {
  const t = useT(SessionsWebMessages)
  const [open, setOpen] = useState(false)
  const body = useId()
  const why = wakeWhyOf(text)
  const title =
    at === undefined
      ? t("woke")
      : sleptAt === undefined
        ? t("wokeAt", { time: at })
        : t("wokeAtAfter", { time: at, ms: at - sleptAt })
  return (
    <section aria-label={t("wakeCard")} className={CARD}>
      <div className="flex items-center gap-2">
        <Sun aria-hidden className="size-3.5 shrink-0 text-secondary" />
        <p className="min-w-0 flex-1 font-medium text-primary">
          {lowered === true ? t("wokeInDefaultMode", { title }) : title}
        </p>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setOpen((was) => !was)}
        >
          {open ? (
            <ChevronDown aria-hidden className="size-3.5" />
          ) : (
            <ChevronRight aria-hidden className="size-3.5" />
          )}
          {open ? t("wakeHide") : t("wakeShow")}
        </Button>
      </div>
      {why === null ? null : <p className="pl-5.5 text-secondary">{why}</p>}
      {open ? (
        <pre
          id={body}
          className="mt-1 overflow-x-auto rounded-md bg-sunken/60 p-2 font-mono text-mono-sm whitespace-pre-wrap text-secondary"
        >
          {text}
        </pre>
      ) : null}
    </section>
  )
}

/** Above my message when it cancelled Claude's wait: Claude reads that it was cancelled. */
export const CancelledWakeLine = () => {
  const t = useT(SessionsWebMessages)
  return (
    <p className="flex items-center justify-end gap-1.5 text-caption text-tertiary">
      <Moon aria-hidden className="size-3 shrink-0" />
      {t("wakeCancelledByMe")}
    </p>
  )
}
