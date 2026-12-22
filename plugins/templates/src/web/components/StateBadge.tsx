import { useT } from "@daive/sdk/i18n/react"
import { StatusBadge, Tooltip } from "@daive/sdk/ui"
import { CircleCheck, CircleDashed, CircleX, RefreshCw } from "lucide-react"
import { TemplatesMessages } from "../../messages.ts"
import type { TemplateState } from "../../shared/template.ts"

const LOOKS = {
  compiled: { tone: "success", icon: CircleCheck },
  changed: { tone: "warning", icon: RefreshCw },
  never: { tone: "neutral", icon: CircleDashed },
  ready: { tone: "success", icon: CircleCheck },
  problems: { tone: "danger", icon: CircleX },
} as const

/** Where a template stands on this machine, and what it means in its tooltip. */
export const StateBadge = ({ state }: { readonly state: TemplateState }) => {
  const t = useT(TemplatesMessages)
  return (
    <Tooltip content={t(`state.${state}Help`)}>
      <span className="inline-flex shrink-0">
        <StatusBadge {...LOOKS[state]} label={t(`state.${state}`)} />
      </span>
    </Tooltip>
  )
}
