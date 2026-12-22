import { issueText } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Badge, Tooltip } from "@daive/sdk/ui"
import { FileClock, Globe, Hand, Lock, PenLine, Quote, Send, TriangleAlert } from "lucide-react"
import { ToolsMessages } from "../../messages.ts"
import type { ToolEntry } from "../../shared/rpcs.ts"
import { declaredOf } from "../../shared/tool.ts"

/** Whether the sessions have it, when they do not: unavailable, or to accept. */
export const StandingBadge = ({ tool }: { readonly tool: ToolEntry }) => {
  const t = useT(ToolsMessages)
  const text = useText()
  if (tool.issues.length > 0) {
    return (
      <Tooltip content={tool.issues.map((issue) => text(issueText(issue))).join(" ")}>
        <span className="relative z-[1]">
          <Badge tone="danger" icon={TriangleAlert}>
            {t("list.unavailable")}
          </Badge>
        </span>
      </Tooltip>
    )
  }
  if (tool.standing === "accepted") return null
  return (
    <Tooltip content={tool.standing === "new" ? t("tool.newHelp") : t("tool.standingChangedHelp")}>
      <span className="relative z-[1]">
        <Badge tone="waiting" icon={Hand}>
          {t("list.toAccept")}
        </Badge>
      </span>
    </Tooltip>
  )
}

/** What a tool is, in words: what it does outside, whether it asks me, who has it. */
export const ToolBadges = ({ tool }: { readonly tool: ToolEntry }) => {
  const t = useT(ToolsMessages)
  const { document, script } = tool
  if (document === null) return <StandingBadge tool={tool} />
  const declared = declaredOf(document)
  const writes = declared.writes || (script?.writes.length ?? 0) > 0
  return (
    <>
      <StandingBadge tool={tool} />
      {script?.approved === false ? (
        <Tooltip content={t("list.scriptChangedHelp")}>
          <span className="relative z-[1]">
            <Badge tone="warning" icon={FileClock}>
              {t("list.scriptChanged")}
            </Badge>
          </span>
        </Tooltip>
      ) : null}
      {writes ? (
        <Badge tone="waiting" variant="outline" icon={Send}>
          {t("list.writes")}
        </Badge>
      ) : script?.effects === "read" ? (
        <Badge tone="neutral" variant="outline" icon={Lock}>
          {t("list.readOnly")}
        </Badge>
      ) : script?.effects === "local" ? (
        <Badge tone="neutral" variant="outline" icon={PenLine}>
          {t("list.local")}
        </Badge>
      ) : null}
      {writes || declared.confirm ? (
        <Badge tone="info" variant="outline" icon={Hand}>
          {t("list.confirm")}
        </Badge>
      ) : null}
      {declared.everywhere ? (
        <Badge tone="working" variant="outline" icon={Globe}>
          {t("list.everywhere")}
        </Badge>
      ) : null}
      {declared.outside ? (
        <Badge tone="neutral" variant="outline" icon={Quote}>
          {t("list.outside")}
        </Badge>
      ) : null}
    </>
  )
}
