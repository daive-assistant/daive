import { type AttentionItem, type AttentionTier, becauseOf, plainLine } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Row, type Tone, useNow } from "@daive/sdk/ui"
import { runAtom, sessionAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  CircleAlert,
  CircleCheck,
  CircleDot,
  CirclePause,
  CircleSlash,
  Hourglass,
} from "lucide-react"
import type { ComponentType } from "react"
import { inputSummary } from "../../sessions/index.ts"
import { DeskWebMessages } from "../messages.ts"
import { waitDetailOf } from "../model/desk.ts"
import { DeskCard, type DeskCardActions } from "./DeskCard.tsx"

/** How long a line's detail may be. */
const DETAIL_MAX = 120

/** Each place of the order: its icon and its tone, beside its name (never by color alone). */
export const TIER_LOOKS: Readonly<
  Record<
    AttentionTier,
    { readonly icon: ComponentType<{ className?: string }>; readonly tone: Tone }
  >
> = {
  expiring: { icon: Hourglass, tone: "waiting" },
  blocking: { icon: CirclePause, tone: "waiting" },
  approve: { icon: CircleDot, tone: "info" },
  broken: { icon: CircleAlert, tone: "danger" },
  review: { icon: CircleCheck, tone: "success" },
}

/** What a request asks, in one line: its tool and what it was called with (`Bash · pnpm test`). */
const RequestDetail = ({
  session,
  request,
}: {
  readonly session: string
  readonly request: string
}) => {
  const t = useT(DeskWebMessages)
  const held = useAtomValue(sessionAtom(session))
  const asked = held?.pending.find((one) => one.id === request)
  if (asked === undefined) return null
  return (
    <>
      {t("detail", {
        tool: plainLine(asked.tool, DETAIL_MAX),
        input: plainLine(inputSummary(asked.input), DETAIL_MAX),
      })}
    </>
  )
}

/**
 * What a run's wait asks, in one line: what a Confirm does (`preview.label`), why a Reply or a
 * Kind waits.
 */
const RunDetail = ({ run, wait }: { readonly run: string; readonly wait: string }) => {
  const text = useText()
  const result = useAtomValue(runAtom(run))
  if (!AsyncResult.isSuccess(result)) return null
  const waiting = result.value.waits.find((one) => one.id === wait)
  if (waiting === undefined) return null
  const said = waitDetailOf(waiting)
  return said === null ? null : <>{plainLine(text(said), DETAIL_MAX)}</>
}

/**
 * One thing that waits for me: what it is, what waits, where, and when it stops or since when;
 * the first line also says why it is first. A click opens it in place, where I answer it
 * (`DeskCard`); once it no longer waits, it says so, greyed, and can no longer be answered.
 */
export const DeskRow = ({
  item,
  first,
  open,
  gone,
  onToggle,
  ...actions
}: {
  readonly item: AttentionItem
  readonly first: boolean
  /** Its card shows under it. */
  readonly open: boolean
  /** Settled elsewhere: it no longer waits for me. */
  readonly gone: boolean
  readonly onToggle: () => void
} & DeskCardActions) => {
  const t = useT(DeskWebMessages)
  const text = useText()
  const now = useNow()
  const look = TIER_LOOKS[item.tier]
  const Icon = gone ? CircleSlash : look.icon
  const detail =
    item.source._tag === "Request" ? (
      <RequestDetail session={item.source.session} request={item.source.request} />
    ) : item.source._tag === "Run" && item.source.wait !== null ? (
      <RunDetail run={item.source.id} wait={item.source.wait} />
    ) : null
  const where = item.context === null ? null : text(item.context)
  const title = text(item.title)
  return (
    <div data-desk-line={item.id} className={gone ? "opacity-60" : undefined}>
      <Row
        onClick={onToggle}
        chevron={false}
        leading={<Icon aria-hidden className="size-4 text-secondary" />}
        title={
          <>
            {title}
            <span className="sr-only">
              {open ? t("closeLine", { title }) : t("openLine", { title })}
            </span>
          </>
        }
        titleHint={title}
        meta={
          gone
            ? [t("noLongerWaits")]
            : detail === null
              ? [text(item.why)]
              : [detail, text(item.why)]
        }
        details={[
          ...(where === null ? [] : [where]),
          ...(first && !gone ? [t("first", { because: text(becauseOf(item)) })] : []),
        ]}
        trailing={
          <span className="text-small text-tertiary tabular-nums">
            {item.expiresAt === null
              ? t("since", { at: item.since })
              : t("stops", { at: item.expiresAt, now })}
          </span>
        }
        tone={gone ? "neutral" : look.tone}
        density="double"
      />
      {open && !gone ? <DeskCard item={item} {...actions} /> : null}
    </div>
  )
}
