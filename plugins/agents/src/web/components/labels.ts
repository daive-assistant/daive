import {
  type Effort,
  type FieldType,
  type TargetKindInfo,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { type IconComponent, useTargetKindIcon } from "@daive/sdk/web"
import { Folder } from "lucide-react"
import { AgentMessages } from "../../messages.ts"
import { type Autonomy, MODELS } from "../../shared/document.ts"

/**
 * A kind no active plugin describes, in words: its last segment, `_` as spaces, capital first
 * (`gitlab.merge_request` gives "Merge request"). Only shown until its plugin is listed.
 */
export const kindWords = (kind: string): string => {
  const words = (kind.split(".").at(-1) ?? kind).replaceAll("_", " ")
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** The name of a kind of target as its plugin says it; in words when no plugin brings it. */
export const useKindLabel = (kinds: ReadonlyArray<TargetKindInfo>) => {
  const text = useText()
  const t = useT(AgentMessages)
  return (kind: string | null): string => {
    if (kind === null || kind === WORKSPACE_KIND) return t("list.anywhere")
    const info = kinds.find((one) => one.kind === kind)
    return info === undefined ? kindWords(kind) : text(info.label)
  }
}

/** The icon of a kind: its plugin's look, a folder for a workspace (and for none). */
export const useKindIcon = (): ((kind: string | null) => IconComponent) => {
  const iconOf = useTargetKindIcon()
  return (kind) => (kind === null ? Folder : iconOf(kind))
}

/**
 * The simple types an input takes in the editor; the others are kept as they are. An agent's
 * inputs go into its prompt, where several lines are `markdown`: plain `text` is not offered.
 */
export const SIMPLE_TYPES = [
  "string",
  "markdown",
  "number",
  "boolean",
  "branch",
  "url",
  "path",
  "date",
] as const
export type SimpleType = (typeof SIMPLE_TYPES)[number]

export const isSimpleType = (type: FieldType): type is SimpleType =>
  typeof type === "string" && (SIMPLE_TYPES as ReadonlyArray<string>).includes(type)

/** A model in words: "Default" when none is set, "Sonnet" for an alias, else its id. */
export const useModelLabel = () => {
  const t = useT(AgentMessages)
  return (model: string | null | undefined): string => {
    if (model === null || model === undefined || model.trim() === "") return t("model.default")
    return (MODELS as ReadonlyArray<string>).includes(model)
      ? `${model.charAt(0).toUpperCase()}${model.slice(1)}`
      : model
  }
}

/** An effort as a tagline: "high effort". */
export const useEffortTag = () => {
  const t = useT(AgentMessages)
  return (effort: Effort): string => t("tag.effort", { level: t(`effort.${effort}`) })
}

/** An autonomy in words: "Ask me", "Auto", "Plan first". */
export const useAutonomyLabel = () => {
  const t = useT(AgentMessages)
  return (autonomy: Autonomy): string => t(`autonomy.${autonomy}`)
}
