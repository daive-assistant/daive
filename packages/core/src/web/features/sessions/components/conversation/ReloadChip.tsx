import type { ReloadNote } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { DaiveLoader } from "@daive/sdk/ui"
import { CircleX, Clock, type LucideIcon, RefreshCw, TriangleAlert } from "lucide-react"
import { SessionsWebMessages } from "../../messages.ts"

const LOOKS: Readonly<
  Record<ReloadNote["outcome"], { readonly icon: LucideIcon; readonly tone: string }>
> = {
  reloaded: { icon: RefreshCw, tone: "text-success" },
  kept: { icon: TriangleAlert, tone: "text-warning" },
  held: { icon: Clock, tone: "text-secondary" },
  failed: { icon: CircleX, tone: "text-danger" },
  reloading: { icon: DaiveLoader, tone: "text-secondary" },
}

/**
 * What Daive did with a file Claude wrote that belongs to a plugin it reloads, under the call's
 * line: the same fact Claude read with its result, in an icon, words and a tone. The error is the
 * plugin's own code's, shown as text.
 */
export const ReloadChip = ({ note }: { readonly note: ReloadNote }) => {
  const t = useT(SessionsWebMessages)
  const { icon: Icon, tone } = LOOKS[note.outcome]
  const words = (() => {
    switch (note.outcome) {
      case "reloaded":
        return t("chipReloaded", { name: note.name, ms: note.ms ?? 0 })
      case "kept":
        return t("chipKept", { name: note.name })
      case "held":
        return t("chipHeld", { name: note.name, first: note.busy[0]?.label ?? "" })
      case "failed":
        return t("chipFailed", { name: note.name })
      case "reloading":
        return t("chipReloading", { name: note.name })
    }
  })()
  return (
    <p className="mt-0.5 ml-5 flex min-w-0 items-center gap-1.5 text-caption">
      <Icon
        aria-hidden
        className={`size-3 shrink-0 ${tone} ${note.outcome === "reloading" ? "animate-rock motion-reduce:animate-none" : ""}`}
      />
      <span className={`shrink-0 ${tone}`}>{words}</span>
      {note.error === null || note.outcome === "reloaded" ? null : (
        <span className="min-w-0 truncate font-mono text-tertiary" title={note.error}>
          · {note.error}
        </span>
      )}
    </p>
  )
}
