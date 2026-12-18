import {
  type AttentionItem,
  type AttentionTier,
  becauseOf,
  plainLine,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Row, type Tone, useNow } from "@daive/sdk/ui"
import { hrefOf, sessionAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { CircleAlert, CircleCheck, CircleDot, CirclePause, Hourglass } from "lucide-react"
import type { ComponentType } from "react"
import { inputSummary } from "../../sessions/index.ts"
import { DeskWebMessages } from "../messages.ts"

/** How long a line's detail may be. */
const DETAIL_MAX = 120

/** Each place of the order: its icon and its tone, beside its name (never by color alone). */
export const TIER_LOOKS: Readonly<
  Record<AttentionTier, { readonly icon: ComponentType<{ className?: string }>; readonly tone: Tone }>
> = {
  expiring: { icon: Hourglass, tone: "waiting" },
  blocking: { icon: CirclePause, tone: "waiting" },
  approve: { icon: CircleDot, tone: "info" },
  broken: { icon: CircleAlert, tone: "danger" },
  review: { icon: CircleCheck, tone: "success" },
}

/** What a request asks, in one line: its tool and what it was called with (`Bash · pnpm test`). */
const RequestDetail = ({ session, request }: { readonly session: string; readonly request: string }) => {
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
 * One thing that waits for me: what it is, what waits, where, and when it stops or since when;
 * the first line also says why it is first. A click opens it where I answer.
 */
export const DeskRow = ({
  item,
  first,
}: {
  readonly item: AttentionItem
  readonly first: boolean
}) => {
  const t = useT(DeskWebMessages)
  const text = useText()
  const now = useNow()
  const look = TIER_LOOKS[item.tier]
  const Icon = look.icon
  const detail =
    item.source._tag === "Request" ? (
      <RequestDetail session={item.source.session} request={item.source.request} />
    ) : null
  const where = item.context === null ? null : text(item.context)
  return (
    <Row
      href={hrefOf(item.href)}
      leading={<Icon aria-hidden className="size-4 text-secondary" />}
      title={text(item.title)}
      titleHint={text(item.title)}
      meta={detail === null ? [text(item.why)] : [detail, text(item.why)]}
      details={[
        ...(where === null ? [] : [where]),
        ...(first ? [t("first", { because: text(becauseOf(item)) })] : []),
      ]}
      trailing={
        <span className="text-small text-tertiary tabular-nums">
          {item.expiresAt === null
            ? t("since", { at: item.since })
            : t("stops", { at: item.expiresAt, now })}
        </span>
      }
      tone={look.tone}
      density="double"
    />
  )
}
