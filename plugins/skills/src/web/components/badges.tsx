import { useT } from "@daive/sdk/i18n/react"
import { Badge, Tooltip } from "@daive/sdk/ui"
import type { IconComponent } from "@daive/sdk/web"
import {
  Bot,
  CircleOff,
  Cloud,
  EyeOff,
  FolderGit2,
  Puzzle,
  Sparkles,
  SquareSlash,
} from "lucide-react"
import { SkillsMessages } from "../../messages.ts"
import type { Invocation, SkillSummary } from "../../shared/skill.ts"

/** The icon of each state of invocation. */
export const INVOCATION_ICONS: Readonly<Record<Invocation, IconComponent>> = {
  auto: Sparkles,
  manual: SquareSlash,
  claudeOnly: Bot,
  inactive: CircleOff,
}

const TONES = {
  auto: "accent",
  manual: "info",
  claudeOnly: "neutral",
  inactive: "neutral",
} as const

/** Who may call the skill: a word and an icon, its rule on hover. */
export const InvocationBadge = ({
  invocation,
  command,
}: {
  readonly invocation: Invocation
  readonly command: string
}) => {
  const t = useT(SkillsMessages)
  return (
    <Tooltip content={t(`invocation.${invocation}.rule`, { command })}>
      <span className="inline-flex">
        <Badge tone={TONES[invocation]} icon={INVOCATION_ICONS[invocation]}>
          {t(`invocation.${invocation}.label`)}
        </Badge>
      </span>
    </Tooltip>
  )
}

/** Where a skill comes from; nothing for mine, but "claude.ai" for a synced one. */
export const PlaceBadge = ({ skill }: { readonly skill: SkillSummary }) => {
  const t = useT(SkillsMessages)
  if (skill.synced) {
    return (
      <Badge tone="neutral" icon={Cloud}>
        claude.ai
      </Badge>
    )
  }
  if (skill.place._tag === "Mine") return null
  const [icon, rule] =
    skill.place._tag === "Plugin"
      ? [Puzzle, t("place.pluginRule", { plugin: skill.placeName ?? "" })]
      : [FolderGit2, t("place.workspaceRule", { workspace: skill.placeName ?? "" })]
  return (
    <Tooltip content={rule}>
      <span className="inline-flex max-w-full">
        <Badge tone="neutral" icon={icon} className="max-w-full truncate">
          {skill.placeName ?? ""}
        </Badge>
      </span>
    </Tooltip>
  )
}

/** "Hidden by my skill /x": a workspace's skill one of mine hides. */
export const ShadowedBadge = ({ by }: { readonly by: string }) => {
  const t = useT(SkillsMessages)
  return (
    <Badge tone="warning" icon={EyeOff}>
      {t("list.shadowed", { command: by })}
    </Badge>
  )
}
