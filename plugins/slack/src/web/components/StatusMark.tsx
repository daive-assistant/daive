import { useT } from "@daive/sdk/i18n/react"
import { StatusBadge, type Tone } from "@daive/sdk/ui"
import {
  Check,
  CirclePause,
  CircleSlash,
  Hand,
  Hourglass,
  Inbox,
  LoaderCircle,
  type LucideIcon,
  OctagonX,
  Scissors,
  Unplug,
  UserX,
} from "lucide-react"
import { SlackMessages } from "../../messages.ts"
import type { WatchStatus } from "../model/watch.ts"

const LOOKS: Readonly<
  Record<WatchStatus["_tag"], { readonly tone: Tone; readonly icon: LucideIcon }>
> = {
  Left: { tone: "warning", icon: Unplug },
  AgentGone: { tone: "danger", icon: UserX },
  AgentUnfit: { tone: "danger", icon: UserX },
  Reading: { tone: "working", icon: LoaderCircle },
  Held: { tone: "neutral", icon: Hourglass },
  Cut: { tone: "warning", icon: Scissors },
  Paused: { tone: "neutral", icon: CirclePause },
  Skipped: { tone: "warning", icon: CircleSlash },
  Failed: { tone: "danger", icon: OctagonX },
  Gathering: { tone: "neutral", icon: Hourglass },
  Unread: { tone: "neutral", icon: Inbox },
  UpToDate: { tone: "success", icon: Check },
}

/** Where a channel I follow stands, in an icon and its words. */
export const StatusMark = ({ status }: { readonly status: WatchStatus }) => {
  const t = useT(SlackMessages)
  const look =
    status._tag === "Held" && status.forMe
      ? ({ tone: "waiting", icon: Hand } as const)
      : LOOKS[status._tag]
  const words = () => {
    switch (status._tag) {
      case "Reading":
        return status.count === null
          ? t("status.Reading")
          : t("status.ReadingOf", { count: status.count })
      case "Gathering":
        return t("status.Gathering", { count: status.count })
      case "Unread":
        return t("status.Unread", { count: status.count })
      case "Held":
        return t(status.forMe ? "status.HeldForMe" : "status.Held")
      default:
        return t(`status.${status._tag}`)
    }
  }
  return <StatusBadge {...look} label={words()} spinning={status._tag === "Reading"} />
}
