import type { EventKind } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button, CodeBlock, Disclosure, InlineStatus, Skeleton } from "@daive/sdk/ui"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useState } from "react"
import { AgentMessages } from "../../../messages.ts"
import type { Subscription } from "../../../shared/document.ts"
import { rehearsalAtom, rehearsalKey } from "../../data/atoms.ts"

/** How long after my last keystroke the rehearsal reads again. */
const SETTLE_MS = 300

/** `value`, once it stopped changing for `ms`. */
const useSettled = (value: string, ms: number): string => {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** One occurrence, folded: when, on what, and unfolded the very letter Claude would have read. */
const Occurrence = ({
  at,
  target,
  letter,
  open,
}: {
  readonly at: number
  readonly target: string
  readonly letter: string
  readonly open: boolean
}) => {
  const t = useT(AgentMessages)
  const f = useFormatters()
  return (
    <Disclosure
      defaultOpen={open}
      title={<span className="tabular-nums">{f.dateTime(at)}</span>}
      meta={<span className="font-mono text-small">{target}</span>}
    >
      <CodeBlock code={letter} filename={t("rehearsal.read")} wrap maxLines={12} />
    </Disclosure>
  )
}

/** What the rehearsal read, once `key` settled: a new key is a new read, the older one dropped. */
const RehearsalResult = ({
  rehearsal,
  kindName,
  filterReads,
  filtering,
}: {
  readonly rehearsal: string
  readonly kindName: string
  readonly filterReads: boolean
  readonly filtering: boolean
}) => {
  const t = useT(AgentMessages)
  const atom = rehearsalAtom(rehearsal)
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  if (AsyncResult.isFailure(result)) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <InlineStatus state={{ error: t("rehearsal.failed") }} />
        <Button size="sm" variant="ghost" onClick={refresh}>
          {t("rehearsal.retry")}
        </Button>
      </div>
    )
  }
  if (!AsyncResult.isSuccess(result)) {
    return (
      <div aria-busy className="flex flex-col gap-2">
        <span className="text-small text-tertiary">{t("rehearsal.loading")}</span>
        <Skeleton className="h-4 w-72" />
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-4 w-64" />
      </div>
    )
  }
  const it = result.value
  const elsewhere =
    it.elsewhere === null ? (
      <p className="text-small text-secondary">{t("rehearsal.empty")}</p>
    ) : (
      <div className="flex flex-col gap-1">
        <p className="text-small text-secondary">{t("rehearsal.elsewhere", { kind: kindName })}</p>
        <Occurrence
          at={it.elsewhere.at}
          target={it.elsewhere.target.label}
          letter={it.elsewhere.letter}
          open={false}
        />
      </div>
    )
  return (
    <div className="flex flex-col gap-2">
      {it.reached > 0 ? (
        <p className="text-body text-primary">
          {t("rehearsal.count", { count: it.reached, runs: it.across, total: it.runs })}{" "}
          <span className="text-secondary">{t("rehearsal.wakes", { count: it.reached })}</span>
        </p>
      ) : (
        <p className="text-body text-primary">
          {it.runs === 0 ? t("rehearsal.never") : t("rehearsal.none")}
        </p>
      )}
      {!filterReads ? (
        <p className="text-small text-secondary">{t("rehearsal.unreadFilter")}</p>
      ) : filtering && it.matched > 0 ? (
        <p className="text-small text-secondary">
          {t("rehearsal.filtered", { matched: it.matched, passed: it.passed })}
        </p>
      ) : null}
      {it.capped === null ? null : (
        <p className="text-small text-tertiary">{t("rehearsal.capped", { count: it.capped })}</p>
      )}
      {it.reached > 0 ? (
        <div className="flex flex-col gap-1">
          {it.hits.map((hit, index) => (
            <Occurrence
              key={`${hit.run}:${hit.at}`}
              at={hit.at}
              target={hit.target.label}
              letter={hit.letter}
              open={index === 0}
            />
          ))}
        </div>
      ) : (
        elsewhere
      )}
    </div>
  )
}

/**
 * The rehearsal of one subscription, under its row: the last 30 days of the journal replayed
 * against the runs of the agent (`RehearseSubscription`), on the subscription as I write it,
 * before I save. It reads again 300 ms after my last keystroke. How many times Claude would have
 * heard it, on how many runs, what its filter left out, and unfolded, the very letter.
 */
export const RehearsalView = ({
  agent,
  index,
  subscription,
  kind,
  kindName,
  filterReads,
}: {
  readonly agent: string
  readonly index: number
  readonly subscription: Subscription
  /** Its event's kind: nothing is rehearsed on an event no plugin tells. */
  readonly kind: EventKind | undefined
  readonly kindName: string
  readonly filterReads: boolean
}) => {
  const t = useT(AgentMessages)
  const settled = useSettled(rehearsalKey(agent, index, subscription), SETTLE_MS)
  if (kind === undefined) return null
  return (
    <section
      aria-label={t("rehearsal.title")}
      aria-live="polite"
      className="flex flex-col gap-2 rounded-lg border border-subtle bg-sunken px-3 py-2.5"
    >
      <h4 className="text-small font-medium text-secondary">{t("rehearsal.title")}</h4>
      <RehearsalResult
        key={settled}
        rehearsal={settled}
        kindName={kindName}
        filterReads={filterReads}
        filtering={(subscription.where ?? "").trim() !== ""}
      />
    </section>
  )
}
