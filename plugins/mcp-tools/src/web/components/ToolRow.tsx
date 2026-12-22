import { issueText } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { KindIcon, RelativeTime } from "@daive/sdk/ui"
import { runMarkOf, StateMark } from "@daive/sdk/web"
import { FileCode2, SlidersHorizontal, Users, Wrench } from "lucide-react"
import type { ReactNode } from "react"
import { ToolsMessages } from "../../messages.ts"
import type { ToolEntry } from "../../shared/rpcs.ts"
import { isGiven, labelOf, type ToolCall, type ToolUser } from "../model/tools.ts"
import { toolHref } from "../routes.ts"
import { ToolBadges } from "./ToolBadges.tsx"

const Meta = ({
  icon: Icon,
  children,
  tone = "text-tertiary",
  title,
}: {
  readonly icon: typeof Wrench
  readonly children: ReactNode
  readonly tone?: string | undefined
  readonly title?: string | undefined
}) => (
  <span className={`inline-flex min-w-0 items-center gap-1 ${tone}`} title={title}>
    <Icon aria-hidden className="size-3 shrink-0" />
    <span className="min-w-0 truncate">{children}</span>
  </span>
)

/**
 * One tool of the list: its label and the name Claude calls, its badges, what Claude reads of it,
 * then a line of facts (its script, who has it, its parameters, its last calls). The label is the
 * link, stretched over the row.
 */
export const ToolRow = ({
  tool,
  users,
  calls,
}: {
  readonly tool: ToolEntry
  readonly users: ReadonlyArray<ToolUser>
  readonly calls: ReadonlyArray<ToolCall>
}) => {
  const t = useT(ToolsMessages)
  const text = useText()
  const { document, script } = tool
  const names = users.map((one) => text(one.label)).join(", ")
  const [last] = calls
  return (
    <div className="relative flex min-w-0 items-start gap-3 px-4 py-3" data-tool={tool.name}>
      <KindIcon
        icon={Wrench}
        tint={isGiven(tool) ? "violet" : "zinc"}
        size={32}
        label={t("nav")}
        className={isGiven(tool) ? undefined : "opacity-60"}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <a
            href={toolHref(tool.name)}
            data-row-link=""
            tabIndex={-1}
            className="min-w-0 truncate font-medium text-primary outline-hidden after:absolute after:inset-0 after:content-['']"
          >
            {labelOf(tool)}
          </a>
          <code className="truncate font-mono text-mono-sm text-tertiary">{`mcp_tools_${tool.name}`}</code>
          <ToolBadges tool={tool} />
        </div>
        {document === null ? (
          <p className="text-small break-words text-secondary">
            {t("list.unreadable")} {tool.issues.map((issue) => text(issueText(issue))).join(" ")}
          </p>
        ) : document.description.trim() === "" ? null : (
          <p className="line-clamp-2 text-small text-secondary">{document.description}</p>
        )}
        {document === null ? null : (
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-caption">
            <Meta
              icon={FileCode2}
              tone={script === null ? "text-danger" : undefined}
              title={document.script}
            >
              {script === null ? (
                t("list.scriptGone", { script: document.script })
              ) : (
                <TextView text={script.label} />
              )}
            </Meta>
            {document.everywhere === true && users.length === 0 ? null : (
              <Meta
                icon={Users}
                tone={users.length > 0 ? "text-secondary" : undefined}
                title={names}
              >
                {users.length > 0
                  ? t("list.byActions", { count: users.length, names })
                  : t("list.noAction")}
              </Meta>
            )}
            {script === null ? null : (
              <Meta icon={SlidersHorizontal}>
                {t("list.parameters", { count: tool.parameters.length })}
              </Meta>
            )}
            {last === undefined ? null : (
              <span className="inline-flex items-center gap-1.5 text-tertiary">
                <StateMark {...runMarkOf(last.run)} iconOnly size="sm" />
                {t("list.calls", { count: calls.length })}
                <span aria-hidden>·</span>
                <RelativeTime at={last.run.createdAt} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
