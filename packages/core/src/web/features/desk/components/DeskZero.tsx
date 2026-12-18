import type { AttentionItem, AttentionView } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, EmptyState, GroupLabel, useNow } from "@daive/sdk/ui"
import { connectionLostAtom, failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Clock, Inbox } from "lucide-react"
import { useState } from "react"
import { snoozeAttentionAtom } from "../data/desk.ts"
import { DeskWebMessages } from "../messages.ts"

/**
 * What I snoozed, with when each comes back and "Bring back": it leaves its snooze at once, and
 * the desk ranks it again. Nothing here waits for me, so it is never counted.
 */
export const DeskSnoozed = ({ items }: { readonly items: ReadonlyArray<AttentionItem> }) => {
  const t = useT(DeskWebMessages)
  const text = useText()
  const now = useNow()
  const lost = useAtomValue(connectionLostAtom)
  const snooze = useAtomSet(snoozeAttentionAtom, { mode: "promiseExit" })
  const [error, setError] = useState<ReturnType<typeof failureTextOf>>(null)
  const bringBack = async (id: string) => {
    setError(failureTextOf(await snooze({ payload: { id, until: null } })))
  }
  return (
    <section aria-labelledby="desk-snoozed" className="flex flex-col gap-1">
      <GroupLabel id="desk-snoozed" icon={Clock} count={items.length} hint={t("snoozedRule")}>
        {t("snoozed")}
      </GroupLabel>
      <ul aria-label={t("snoozedList")} className="flex flex-col">
        {items.map((item) => {
          const title = text(item.title)
          return (
            <li key={item.id} className="flex min-w-0 items-center gap-3 py-1.5 text-small">
              <Clock aria-hidden className="size-4 shrink-0 text-secondary" />
              <span className="min-w-0 flex-1 truncate text-primary">
                {title}
                <span className="text-secondary"> · {text(item.why)}</span>
              </span>
              {item.snoozedUntil === null ? null : (
                <span className="shrink-0 text-tertiary tabular-nums">
                  {t("backAt", { at: item.snoozedUntil, now })}
                </span>
              )}
              <Button
                variant="ghost"
                size="sm"
                aria-label={t("bringBackLabel", { title })}
                disabledReason={lost ? t("reconnecting") : undefined}
                onClick={() => void bringBack(item.id)}
              >
                {t("bringBack")}
              </Button>
            </li>
          )
        })}
      </ul>
      {error === null ? null : (
        <p role="alert" className="text-small text-danger">
          <TextView text={error} />
        </p>
      )}
    </section>
  )
}

/** Nothing waits for me: it says so calmly, and shows what I snoozed, when it comes back. */
export const DeskZero = ({ view }: { readonly view: AttentionView }) => {
  const t = useT(DeskWebMessages)
  return (
    <div className="flex flex-col gap-6">
      <EmptyState
        icon={Inbox}
        size="hero"
        title={t("emptyTitle")}
        description={t("emptyDescription")}
      />
      {view.snoozed.length === 0 ? null : <DeskSnoozed items={view.snoozed} />}
    </div>
  )
}
