import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Button,
  Elapsed,
  List,
  LogView,
  Row,
  SkeletonText,
} from "@daive/sdk/ui"
import { hrefOf, loadableOf, navigate } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { MessageSquare } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import type { LoopView, Round } from "../../shared/loop.ts"
import type { Until } from "../../shared/until.ts"
import { roundKeyOf, roundOutputAtom } from "../data/atoms.ts"
import { type Column, LIST_PAGE, listOf, valueText } from "../model/pulse.ts"
import { LOOK_ICONS, LOOK_TONES, useLookWord } from "./MarkView.tsx"
import { useRoundName } from "./Pulse.tsx"

/** The address of a session's page. */
const sessionPath = (session: string) => `/sessions/${encodeURIComponent(session)}`

/** The end of what the check said after round `n`, read when its line opens. */
const RoundOutput = ({ run, n }: { readonly run: string; readonly n: number }) => {
  const t = useT(LoopsMessages)
  const result = useAtomValue(roundOutputAtom(roundKeyOf(run, n)))
  return (
    <AsyncContent
      state={loadableOf(result)}
      skeleton={<SkeletonText lines={3} />}
      errorTitle={t("list.outputError")}
    >
      {(text) => (
        <LogView text={text ?? ""} empty={t("list.outputEmpty")} aria-label={t("list.output")} />
      )}
    </AsyncContent>
  )
}

/** What a round's line shows once open: what Claude learned, the check's output, its conversation. */
const RoundDetails = ({ run, round }: { readonly run: string; readonly round: Round }) => {
  const t = useT(LoopsMessages)
  return (
    <div className="flex flex-col gap-3 px-3 pb-3">
      {round.learned.trim() === "" ? null : (
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-2 text-small font-medium text-primary">
            {t("list.learned")}
            <Badge>{t("list.claudesWords")}</Badge>
          </span>
          <p className="whitespace-pre-wrap text-small text-secondary">{round.learned}</p>
        </div>
      )}
      {round.measure === null ? null : (
        <div className="flex flex-col gap-1">
          <span className="text-small font-medium text-primary">{t("list.output")}</span>
          <RoundOutput run={run} n={round.n} />
        </div>
      )}
      {round.session === null ? null : (
        <span>
          <Button
            variant="secondary"
            size="sm"
            icon={MessageSquare}
            href={hrefOf(sessionPath(round.session))}
            shortcut="O"
          >
            {t("list.open")}
          </Button>
        </span>
      )}
    </div>
  )
}

/** One line of the list: a round, or rounds that found nothing folded in one. */
const RoundLine = ({
  column,
  until,
  open,
  onToggle,
}: {
  readonly column: Column
  readonly until: Until | null
  readonly open: boolean
  readonly onToggle: () => void
}) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  const word = useLookWord()
  const name = useRoundName()
  const Icon = LOOK_ICONS[column.look]
  const round = column.round
  const value = column.value === null ? null : valueText(until, column.value)
  const title = (
    <span className="flex items-center gap-2">
      <span className="tabular-nums">{name(column)}</span>
      <span className="text-secondary">{word(column.look)}</span>
      {value === null ? null : <span className="tabular-nums">{value}</span>}
    </span>
  )
  const badges =
    round?.newTack && column.look !== "newTack" ? <Badge>{word("newTack")}</Badge> : null
  const meta: Array<ReactNode> = []
  if (round === null) {
    meta.push(
      t("list.nothing", {
        n: column.to - column.from + 1,
        from: f.time(column.startedAt),
        to: f.time(column.endedAt ?? column.startedAt),
      }),
    )
  } else {
    if (round.error !== null) meta.push(<TextView key="error" text={round.error} />)
    if (round.did.trim() !== "") meta.push(<span key="did">{round.did}</span>)
    if (round.sleep !== null) {
      meta.push(<span key="sleep">{t("list.sleep", { at: f.time(round.sleep.deadline) })}</span>)
    }
  }
  const late =
    round !== null && round.lateMs > 0
      ? t("list.late", { late: f.duration(round.lateMs) })
      : undefined
  const trailing = (
    <span className="flex items-center gap-3 text-small text-secondary tabular-nums">
      {column.endedAt === null ? (
        <Elapsed from={column.startedAt} />
      ) : (
        <span>{f.duration(column.endedAt - column.startedAt)}</span>
      )}
      {column.usd > 0 ? <span>{f.usd(column.usd)}</span> : null}
    </span>
  )
  return (
    <Row
      leading={<Icon aria-hidden className={`size-4 ${LOOK_TONES[column.look]}`} />}
      title={title}
      badges={badges}
      meta={meta.length === 0 ? undefined : meta}
      details={late}
      trailing={trailing}
      chevron={false}
      selected={open}
      {...(round === null ? {} : { onClick: onToggle })}
    />
  )
}

/**
 * The rounds of a loop, the latest first, 20 at a time: a round's line unfolds (`Enter`) to what
 * Claude learned, the end of what the check said (read on opening) and its conversation (`o`).
 * Rounds that found nothing in a row are one line.
 */
export const RoundList = ({
  run,
  loop,
  until,
  picked,
}: {
  readonly run: string
  readonly loop: LoopView
  readonly until: Until | null
  /** A round picked in the pulse: its line opens. */
  readonly picked: { readonly key: string; readonly at: number } | null
}) => {
  const t = useT(LoopsMessages)
  const [shown, setShown] = useState(LIST_PAGE)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const { rows, earlier } = listOf(loop, shown)

  // A pick opens its line once: the loop changing afterwards does not open it again.
  const latest = useRef(loop)
  latest.current = loop
  useEffect(() => {
    if (picked === null) return
    setOpen((before) => new Set([...before, picked.key]))
    const loop = latest.current
    const position = listOf(loop, loop.beats.length).rows.findIndex((row) => row.key === picked.key)
    if (position >= 0) setShown((before) => Math.max(before, position + 1))
  }, [picked])

  const toggle = (key: string) =>
    setOpen((before) => {
      const next = new Set(before)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const onKey = (event: KeyboardEvent<HTMLElement>, column: Column): boolean => {
    if (event.key !== "o" || event.metaKey || event.ctrlKey || event.altKey) return false
    const session = column.round?.session ?? null
    if (session === null) return false
    navigate(sessionPath(session))
    return true
  }

  return (
    <div className="flex flex-col gap-2">
      <List
        items={rows}
        getKey={(column) => column.key}
        aria-label={t("list.label")}
        onOpen={(column) => {
          if (column.round !== null) toggle(column.key)
        }}
        onKey={onKey}
        renderRow={(column) => (
          <div>
            <RoundLine
              column={column}
              until={until}
              open={open.has(column.key)}
              onToggle={() => toggle(column.key)}
            />
            {column.round !== null && open.has(column.key) ? (
              <RoundDetails run={run} round={column.round} />
            ) : null}
          </div>
        )}
      />
      {earlier > 0 ? (
        <span>
          <Button variant="ghost" size="sm" onClick={() => setShown(shown + LIST_PAGE)}>
            {t("list.earlier", { n: Math.min(earlier, LIST_PAGE) })}
          </Button>
        </span>
      ) : null}
    </div>
  )
}
