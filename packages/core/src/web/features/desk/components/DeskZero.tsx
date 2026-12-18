import type { AttentionItem, AttentionView } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Elapsed, EmptyState, GroupLabel, useNow } from "@daive/sdk/ui"
import {
  ClaudeWriting,
  connectionLostAtom,
  failureTextOf,
  heldSessionsAtom,
  hrefOf,
  useOpenPalette,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Activity, CircleCheck, Clock, LoaderCircle, Plus, Search } from "lucide-react"
import { useMemo, useState } from "react"
import { newSession } from "../../catalog/index.ts"
import { runsAtom, useUpNext } from "../../runs/index.ts"
import { clearedAtom, snoozeAttentionAtom } from "../data/desk.ts"
import { DeskWebMessages } from "../messages.ts"
import { workOf } from "../model/work.ts"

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

/** What works for me, one line each: where it is, what it does, how long, with Up next beside. */
const DeskWorking = ({ work }: { readonly work: ReturnType<typeof workOf> }) => {
  const t = useT(DeskWebMessages)
  const upNext = useUpNext()
  return (
    <section aria-labelledby="desk-working" className="flex flex-col gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <GroupLabel id="desk-working" icon={Activity} count={work.total} hint={t("workingRule")}>
          {t("working")}
        </GroupLabel>
        {upNext === null ? null : (
          <span className="ml-auto text-small text-secondary tabular-nums">
            {upNext.doneAt === null
              ? t("upNext", { count: upNext.count })
              : t("upNextAt", { count: upNext.count, at: upNext.doneAt })}
          </span>
        )}
      </div>
      <ul aria-label={t("workingList")} className="flex flex-col">
        {work.lines.map((line) => (
          <li key={line.id} className="flex min-w-0 items-center gap-3 py-1.5 text-small">
            <LoaderCircle aria-hidden className="size-4 shrink-0 text-secondary" />
            <span className="sr-only">{t("workingNow")}</span>
            <a
              href={hrefOf(line.href)}
              className="min-w-0 flex-1 truncate text-primary hover:underline"
            >
              {line.title}
              {line.detail === null ? null : (
                <span className="text-secondary"> · {line.detail}</span>
              )}
            </a>
            {line.writing ? <ClaudeWriting /> : null}
            {line.since === null ? null : (
              <Elapsed from={line.since} className="shrink-0 text-tertiary" />
            )}
          </li>
        ))}
      </ul>
      {work.total > work.lines.length ? (
        <p className="text-small text-tertiary">
          {t("workingMore", { count: work.total - work.lines.length })}
        </p>
      ) : null}
    </section>
  )
}

/** What I settled from the desk lately, each with "Open". */
const DeskCleared = () => {
  const t = useT(DeskWebMessages)
  const text = useText()
  const cleared = useAtomValue(clearedAtom)
  if (cleared.length === 0) return null
  return (
    <section aria-labelledby="desk-cleared" className="flex flex-col gap-1">
      <GroupLabel
        id="desk-cleared"
        icon={CircleCheck}
        count={cleared.length}
        hint={t("clearedRule")}
      >
        {t("cleared")}
      </GroupLabel>
      <ul aria-label={t("clearedList")} className="flex flex-col">
        {cleared.map((entry) => {
          const title = text(entry.title)
          return (
            <li key={entry.id} className="flex min-w-0 items-center gap-3 py-1.5 text-small">
              <CircleCheck aria-hidden className="size-4 shrink-0 text-secondary" />
              <span className="min-w-0 flex-1 truncate text-primary">
                {title}
                <span className="text-secondary">
                  {" · "}
                  {t("clearedLine", { how: t(`how.${entry.how}`), at: entry.at })}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                href={hrefOf(entry.href)}
                aria-label={t("openLabel", { title })}
              >
                {t("open")}
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * Nothing waits for me: it says so calmly, then shows what works for me (with Up next and around
 * when it is done), what I snoozed, when it comes back, and what I just cleared; and the two ways
 * to start something. With no session and no run at all, it says that nothing works yet either, and
 * shows none of those.
 */
export const DeskZero = ({ view }: { readonly view: AttentionView }) => {
  const t = useT(DeskWebMessages)
  const text = useText()
  const openPalette = useOpenPalette()
  const sessions = useAtomValue(heldSessionsAtom)
  const runs = useAtomValue(runsAtom)
  const cleared = useAtomValue(clearedAtom)
  const read = AsyncResult.isSuccess(sessions) && AsyncResult.isSuccess(runs)
  const work = useMemo(
    () =>
      workOf(
        AsyncResult.isSuccess(sessions) ? sessions.value : [],
        AsyncResult.isSuccess(runs) ? runs.value : [],
        text,
      ),
    [sessions, runs, text],
  )
  const nothingYet =
    read &&
    sessions.value.length === 0 &&
    runs.value.length === 0 &&
    view.snoozed.length === 0 &&
    cleared.length === 0
  return (
    <div className="flex flex-col gap-6">
      <EmptyState
        icon={CircleCheck}
        size="hero"
        className="py-10"
        title={t("emptyTitle")}
        description={
          nothingYet
            ? t("zeroNothing")
            : work.total > 0
              ? t("zeroWorking", { count: work.total })
              : t("emptyDescription")
        }
      />
      {nothingYet ? null : (
        <>
          {work.total === 0 ? null : <DeskWorking work={work} />}
          {view.snoozed.length === 0 ? null : <DeskSnoozed items={view.snoozed} />}
          <DeskCleared />
        </>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="primary" icon={Plus} shortcut="C" onClick={() => newSession()}>
          {t("newSession")}
        </Button>
        <Button variant="secondary" icon={Search} shortcut="Mod+K" onClick={() => openPalette()}>
          {t("launchAction")}
        </Button>
      </div>
    </div>
  )
}
