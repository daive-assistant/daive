import { parseEventLetter } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { eventKindsValueAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { ChevronRight, Zap } from "lucide-react"
import { useId, useState } from "react"
import { SessionsWebMessages } from "../../messages.ts"

/**
 * The line of a letter Daive sent Claude about the events its session listens to (`events`
 * letter): each event by its kind's label, its target and its time, the others counted. It is
 * never drawn as a message of mine; it unfolds on what Claude read, word for word.
 */
export const EventLetterLine = ({ text }: { readonly text: string }) => {
  const t = useT(SessionsWebMessages)
  const words = useText()
  const kinds = useAtomValue(eventKindsValueAtom)
  const [open, setOpen] = useState(false)
  const body = useId()
  const letter = parseEventLetter(text)
  const events = letter?.events ?? []
  const labelOf = (name: string) => {
    const kind = kinds?.find((one) => one.name === name)
    return kind === undefined ? name : words(kind.label)
  }
  return (
    <div className="flex flex-col gap-1" data-event-letter={events.map((one) => one.id).join(" ")}>
      <div className="flex items-center gap-2 text-small text-secondary">
        <span aria-hidden className="h-px w-4 shrink-0 bg-border" />
        <Zap aria-hidden className="size-3.5 shrink-0 text-accent" />
        <ul className="flex min-w-0 flex-wrap items-center gap-x-3">
          {events.map((event) => (
            <li key={event.id} className="min-w-0 truncate">
              {t("letter.heard", {
                event: labelOf(event.name),
                target: event.target,
                time: event.at,
              })}
            </li>
          ))}
          {letter !== null && letter.more > 0 ? (
            <li className="text-tertiary">{t("letter.more", { count: letter.more })}</li>
          ) : null}
        </ul>
        <span aria-hidden className="h-px flex-1 bg-border" />
        {(letter?.offers ?? []).map((offer) => (
          <span key={offer.key} className="shrink-0 text-tertiary">
            {t("letter.offers", { label: offer.label })}
          </span>
        ))}
        <Button
          size="sm"
          variant="ghost"
          icon={ChevronRight}
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setOpen((was) => !was)}
        >
          {open ? t("letter.unread") : t("letter.read")}
        </Button>
      </div>
      {open ? (
        <pre
          id={body}
          className="max-h-80 overflow-auto rounded-md bg-sunken p-3 text-small text-secondary break-words whitespace-pre-wrap"
        >
          {text}
        </pre>
      ) : null}
    </div>
  )
}
