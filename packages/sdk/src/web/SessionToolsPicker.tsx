import { useAtomValue } from "@effect/atom-react"
import { Globe, Hand, Send, Wrench } from "lucide-react"
import { useMemo, useState } from "react"
import type { SessionToolInfo } from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import { Badge, foldText, SearchField, Skeleton, Switch, Tooltip } from "../ui/index.ts"
import { catalogValueAtom } from "./catalog.ts"
import { SdkWebMessages } from "./messages.ts"
import { hrefOf, pluginRoute } from "./router.tsx"

/** The tools an action may give its sessions: offered by their plugin, or every session's. */
export const pickableTools = (
  tools: ReadonlyArray<SessionToolInfo>,
): ReadonlyArray<SessionToolInfo> => tools.filter((tool) => tool.offered || tool.everywhere)

/**
 * `selected` with the tool `id` given (`on`) or taken back, in the order it was: what the picker
 * hands back. Ids it does not know (an operation's, a tool gone) are kept as they are. Pure.
 */
export const toggledTools = (
  selected: ReadonlyArray<string>,
  id: string,
  on: boolean,
): ReadonlyArray<string> =>
  on ? (selected.includes(id) ? selected : [...selected, id]) : selected.filter((one) => one !== id)

/** Whether `tool` matches what is typed: its words, its id, its name, its plugin. Pure. */
export const toolMatches = (tool: SessionToolInfo, label: string, query: string): boolean => {
  const words = foldText(query.trim())
  if (words === "") return true
  const haystack = foldText([label, tool.id, tool.name, tool.description, tool.plugin].join(" "))
  return words.split(/\s+/).every((word) => haystack.includes(word))
}

export interface SessionToolsPickerProps {
  /**
   * What the action names, by id (`<plugin>.<name>`, or an operation's id): the picker turns the
   * tools it lists on and off in it, and leaves the other ids as they are.
   */
  readonly selected: ReadonlyArray<string>
  readonly onChange: (selected: ReadonlyArray<string>) => void
  /** A narrow place (a side panel): one column, no description under each tool. */
  readonly compact?: boolean | undefined
  readonly className?: string | undefined
}

const SEARCH_FROM = 6

/**
 * "Tools": the session tools an action gives the Claude sessions it opens (an agent), from the
 * catalog: the plugins' offered tools, each with its switch; the ones every session already has
 * are shown on, and cannot be turned off here. Each says whether it acts outside and whether it
 * asks at every call.
 */
export const SessionToolsPicker = ({
  selected,
  onChange,
  compact = false,
  className,
}: SessionToolsPickerProps) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const [query, setQuery] = useState("")
  // Ordered by what was given when it opened: a switch turned does not move its row.
  const [givenFirst] = useState(() => new Set(selected))
  const tools = useMemo(() => (catalog === null ? [] : pickableTools(catalog.tools)), [catalog])
  const labelOf = (tool: SessionToolInfo) => (tool.label === null ? tool.id : text(tool.label))
  const plugins = new Set(tools.map((tool) => tool.plugin))
  const shown = tools
    .filter((tool) => toolMatches(tool, labelOf(tool), query))
    .toSorted(
      (a, b) =>
        Number(b.everywhere) - Number(a.everywhere) ||
        Number(givenFirst.has(b.id)) - Number(givenFirst.has(a.id)) ||
        labelOf(a).localeCompare(labelOf(b)),
    )
  const given = tools.filter((tool) => !tool.everywhere && selected.includes(tool.id)).length
  const everywhere = tools.filter((tool) => tool.everywhere).length

  return (
    <div
      className={`flex min-w-0 flex-col overflow-hidden rounded-lg border border-subtle bg-surface ${className ?? ""}`}
      data-testid="session-tools-picker"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-subtle bg-sunken/60 px-3 py-2">
        <Wrench aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        <span className="min-w-0 flex-1 truncate text-small text-secondary" aria-live="polite">
          {catalog !== null ? t("toolPicker.summary", { given, everywhere }) : null}
        </span>
        {tools.length >= SEARCH_FROM ? (
          <SearchField
            size="sm"
            value={query}
            onChange={setQuery}
            placeholder={t("toolPicker.search")}
            className={compact ? "w-full" : "w-48"}
          />
        ) : null}
      </div>
      {catalog === null ? (
        <div className="flex flex-col gap-2 p-3" role="status" aria-label={t("toolPicker.loading")}>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-2/3" />
        </div>
      ) : tools.length === 0 ? (
        <div className="flex flex-col items-start gap-1 px-3 py-3">
          <p className="text-small font-medium text-primary">{t("toolPicker.empty")}</p>
          <p className="text-small text-secondary">{t("toolPicker.emptyHelp")}</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="px-3 py-3 text-small text-secondary">{t("toolPicker.noMatch", { query })}</p>
      ) : (
        <ul aria-label={t("toolPicker.label")} className="flex flex-col divide-y divide-subtle">
          {shown.map((tool) => {
            const on = tool.everywhere || selected.includes(tool.id)
            const label = labelOf(tool)
            return (
              <li
                key={tool.id}
                data-tool={tool.id}
                className={`flex min-w-0 items-start gap-2.5 px-3 py-2 transition-colors ${on ? "bg-accent-soft/40" : "hover:bg-hover"}`}
              >
                <span
                  aria-hidden
                  className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border ${on ? "border-tint-violet-line bg-tint-violet text-tint-violet-fg" : "border-subtle bg-sunken text-tertiary"}`}
                >
                  <Wrench className="size-3.5" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 truncate text-small font-medium text-primary">
                      {label}
                    </span>
                    <span className="truncate font-mono text-[11px] text-tertiary">
                      {tool.name}
                    </span>
                    {tool.everywhere ? (
                      <Tooltip content={t("toolPicker.everywhereHelp")}>
                        <span>
                          <Badge tone="accent" icon={Globe}>
                            {t("toolPicker.everywhere")}
                          </Badge>
                        </span>
                      </Tooltip>
                    ) : null}
                    {tool.writes ? (
                      <Tooltip content={t("toolPicker.writesHelp")}>
                        <span>
                          <Badge tone="waiting" icon={Send}>
                            {t("toolPicker.writes")}
                          </Badge>
                        </span>
                      </Tooltip>
                    ) : null}
                    {tool.confirm === true ? (
                      <Tooltip content={t("toolPicker.confirmHelp")}>
                        <span>
                          <Badge tone="info" icon={Hand}>
                            {t("toolPicker.confirm")}
                          </Badge>
                        </span>
                      </Tooltip>
                    ) : null}
                    {plugins.size > 1 ? (
                      <a
                        href={hrefOf(pluginRoute(tool.plugin))}
                        className="text-[11px] text-tertiary underline-offset-2 hover:text-accent hover:underline"
                      >
                        {tool.plugin}
                      </a>
                    ) : null}
                  </div>
                  {compact || tool.description.trim() === "" ? null : (
                    <p
                      className="line-clamp-1 text-[12px] leading-snug text-tertiary"
                      title={tool.description}
                    >
                      {tool.description}
                    </p>
                  )}
                </div>
                <Switch
                  className="mt-0.5 shrink-0"
                  label={t("toolPicker.give", { tool: label })}
                  labelHidden
                  checked={on}
                  disabled={tool.everywhere}
                  onChange={(next) => onChange(toggledTools(selected, tool.id, next))}
                />
              </li>
            )
          })}
        </ul>
      )}
      {tools.length === 0 || plugins.size !== 1 ? null : (
        <div className="flex justify-end border-t border-subtle px-3 py-1.5">
          <a
            href={hrefOf(pluginRoute([...plugins][0] ?? ""))}
            className="text-[12px] text-tertiary underline-offset-2 hover:text-accent hover:underline"
          >
            {t("toolPicker.manage")}
          </a>
        </div>
      )}
    </div>
  )
}
