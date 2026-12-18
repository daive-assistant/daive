import type { ToolResult, ToolUse } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { CopyButton, Diff, diffHunks, diffStats } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { catalogValueAtom, PluginBoundary, useSlots } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import {
  Bot,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  FilePen,
  FilePlus,
  FileText,
  Globe,
  ListTodo,
  LoaderCircle,
  type LucideIcon,
  Map as MapIcon,
  MessageCircleQuestionMark,
  Plug,
  Search,
  ShieldQuestionMark,
  Sparkles,
  SquareTerminal,
  Wrench,
} from "lucide-react"
import { type ReactNode, useContext, useMemo } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import type { ToolItem } from "../../model/conversationModel.ts"
import type { Row } from "../../model/rowsModel.ts"
import { endLookOf } from "../../model/shellModel.ts"
import {
  daiveToolLabelOf,
  editOf,
  isFailedResult,
  languageOf,
  lookOf,
  ranByMeOf,
  relativePath,
  type ToolBadge,
  type ToolKind,
  todosOf,
} from "../../model/toolLooks.ts"
import { OpenFileInSide } from "../session/SessionSides.tsx"
import { CommandOutput, EndChip } from "./Commands.tsx"
import { ShownHit } from "./folds.tsx"
import { ReloadChip } from "./ReloadChip.tsx"
import { useSessionFacts } from "./SessionActions.tsx"

export const TOOL_ICONS: Readonly<Record<ToolKind, LucideIcon>> = {
  shell: SquareTerminal,
  edit: FilePen,
  write: FilePlus,
  read: FileText,
  search: Search,
  web: Globe,
  todos: ListTodo,
  subagent: Bot,
  question: MessageCircleQuestionMark,
  plan: MapIcon,
  skill: Sparkles,
  mcp: Plug,
  other: Wrench,
}

/** How a call went, as its line tells it: running, done, failed, or ended without a result. */
export type CallState = "running" | "ok" | "error" | "unfinished" | "asks"

export const callStateOf = (item: ToolItem, ended: boolean): CallState => {
  if (item.result !== null) return isFailedResult(item.result) ? "error" : "ok"
  if (item.request !== null && item.request.answer === null && !ended) return "asks"
  return ended ? "unfinished" : "running"
}

const STATE_LABEL = {
  running: "toolRunning",
  ok: "toolDone",
  error: "toolFailed",
  unfinished: "toolNoResult",
  asks: "toolAsks",
} as const

const STATE_ICON: Readonly<Record<CallState, string>> = {
  running: "animate-spin text-working-dot motion-reduce:animate-none",
  ok: "text-working-dot",
  error: "text-danger-dot",
  unfinished: "text-tertiary",
  asks: "text-waiting-dot",
}

/** The `+12 −3` of an edit, from its diff. */
const EditBadge = ({ input }: { readonly input: unknown }) => {
  const stats = useMemo(
    () =>
      (editOf(input) ?? [])
        .map(({ before, after }) => diffStats(diffHunks(before, after)))
        .reduce(
          (all, one) => ({ added: all.added + one.added, removed: all.removed + one.removed }),
          { added: 0, removed: 0 },
        ),
    [input],
  )
  return (
    <span className="flex shrink-0 gap-1 font-mono tabular-nums">
      <span className="text-success">+{stats.added}</span>
      <span className="text-danger">−{stats.removed}</span>
    </span>
  )
}

/** The fact a call's line ends with. */
const Badge = ({ badge }: { readonly badge: ToolBadge }) => {
  const t = useT(SessionsWebMessages)
  switch (badge.kind) {
    case "exit":
      return (
        <span className="shrink-0 font-mono text-danger">
          {t("badgeExit", { code: badge.code })}
        </span>
      )
    case "mine": {
      const look = endLookOf(badge.end)
      return (
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-sm bg-selected px-1 text-caption font-medium text-accent">
            {t("shellBadge")}
          </span>
          {look === null ? null : <EndChip look={look} />}
        </span>
      )
    }
    case "lines":
      return (
        <span className="shrink-0 text-tertiary">{t("badgeLines", { count: badge.count })}</span>
      )
    case "results":
      return (
        <span className="shrink-0 text-tertiary">{t("badgeResults", { count: badge.count })}</span>
      )
    case "todos":
      return (
        <span className="shrink-0 text-tertiary tabular-nums">
          {t("badgeTodos", { done: badge.done, total: badge.total })}
        </span>
      )
  }
}

/** A part of a call's body: an uppercase title, then the text, copied on hover. */
const Block = ({
  title,
  text,
  danger = false,
}: {
  readonly title: string
  readonly text: string
  readonly danger?: boolean
}) => {
  const t = useT(SessionsWebMessages)
  return (
    <div className="group/block flex min-w-0 flex-col gap-1">
      <p className="text-caption font-medium tracking-wide text-tertiary uppercase">{title}</p>
      <div className="relative">
        <pre
          className={`max-h-64 overflow-auto rounded-md bg-sunken px-2.5 py-2 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap ${
            danger ? "text-danger" : "text-primary"
          }`}
        >
          {text}
        </pre>
        {/* Its own box: the button's frame is `relative`, which would put it in the flow. */}
        <div className="absolute top-1 right-1 opacity-0 transition-opacity group-hover/block:opacity-100 focus-within:opacity-100">
          <CopyButton value={text} label={t("copy")} />
        </div>
      </div>
    </div>
  )
}

/** What a call gave back; "No output" in italics when it gave none. */
const Output = ({ result }: { readonly result: ToolResult }) => {
  const t = useT(SessionsWebMessages)
  return result.text.trim() === "" ? (
    <p className="text-small text-tertiary italic">{t("noOutput")}</p>
  ) : (
    <Block title={t("blockOutput")} text={result.text} danger={result.isError} />
  )
}

const recordOf = (input: unknown): Readonly<Record<string, unknown>> =>
  typeof input === "object" && input !== null ? (input as Readonly<Record<string, unknown>>) : {}

const stringOf = (input: Readonly<Record<string, unknown>>, key: string) => {
  const value = input[key]
  return typeof value === "string" ? value : ""
}

/** The body of a call, by its kind, in titled blocks. */
const Body = ({
  use,
  result,
  kind,
  cwd,
}: {
  readonly use: ToolUse
  readonly result: ToolResult | null
  readonly kind: ToolKind
  readonly cwd: string
}) => {
  const t = useT(SessionsWebMessages)
  const args = recordOf(use.input)
  const path = relativePath(stringOf(args, "file_path"), cwd)
  switch (kind) {
    case "shell": {
      const description = stringOf(args, "description")
      // Run on my machine instead: what it printed, not Claude Code's refusal around it.
      const mine = ranByMeOf(result)
      return (
        <div className="flex flex-col gap-2">
          {description === "" ? null : <p className="text-small text-secondary">{description}</p>}
          <Block title={t("blockCommand")} text={stringOf(args, "command")} />
          {mine !== null ? (
            <CommandOutput stdout={mine.stdout} stderr={mine.stderr} />
          ) : result === null ? null : (
            <Output result={result} />
          )}
        </div>
      )
    }
    case "edit":
      return (
        <div className="flex flex-col gap-2">
          {(editOf(use.input) ?? []).map(({ before, after }, index) => (
            <Diff
              key={index}
              hunks={diffHunks(before, after)}
              path={path}
              language={languageOf(path)}
              numbered={false}
              wrap
            />
          ))}
          {result?.isError === true ? <Output result={result} /> : null}
        </div>
      )
    case "write":
      return <Block title={path} text={stringOf(args, "content")} />
    case "read":
      // Its path is on the call's line: the body is what it read.
      return result === null ? null : result.isError ? (
        <Output result={result} />
      ) : (
        <Block title={t("blockExcerpt")} text={result.text} />
      )
    case "search":
      return (
        <div className="flex flex-col gap-2">
          <Block title={t("blockPattern")} text={stringOf(args, "pattern")} />
          {stringOf(args, "path") === "" ? null : (
            <p className="text-small text-secondary">
              {t("searchIn", { path: relativePath(stringOf(args, "path"), cwd) })}
            </p>
          )}
          {result === null ? null : <Output result={result} />}
        </div>
      )
    case "todos":
      return (
        <ul className="flex flex-col gap-1">
          {todosOf(use.input).map((todo) => (
            <li key={todo.content} className="flex items-start gap-2 text-small">
              {todo.status === "completed" ? (
                <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success-dot" />
              ) : todo.status === "in_progress" ? (
                <CircleDot aria-hidden className="mt-0.5 size-3.5 shrink-0 text-working-dot" />
              ) : (
                <Circle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-disabled" />
              )}
              <span
                className={
                  todo.status === "completed"
                    ? "text-secondary line-through"
                    : todo.status === "in_progress"
                      ? "font-medium text-primary"
                      : "text-primary"
                }
              >
                {todo.status === "in_progress" ? todo.activeForm : todo.content}
              </span>
            </li>
          ))}
        </ul>
      )
    case "subagent":
      return result === null ? null : (
        <div className="flex flex-col gap-1">
          <p className="text-caption font-medium tracking-wide text-tertiary uppercase">
            {t("subagentReport")}
          </p>
          <Markdown source={result.text} variant="compact" fold={{ maxHeight: 180 }} />
        </div>
      )
    default:
      return (
        <div className="flex flex-col gap-2">
          <Block title={t("callInput")} text={JSON.stringify(use.input, null, 2)} />
          {result === null ? null : <Output result={result} />}
        </div>
      )
  }
}

/**
 * What Daive kept of a call of one of its tools: how long it took, and what its program wrote
 * to its log; nothing for another tool.
 */
const CallDetails = ({ result }: { readonly result: ToolResult | null }) => {
  const t = useT(SessionsWebMessages)
  const details = result?.details
  if (details === undefined) return null
  return (
    <div className="mt-2 flex flex-col gap-2">
      <p className="text-caption text-tertiary">{t("callDuration", { ms: details.durationMs })}</p>
      {details.log === null || details.log.trim() === "" ? null : (
        <Block title={t("callLog")} text={details.log} />
      )}
    </div>
  )
}

/**
 * The line of a call: its icon in place telling how it went (a violet spinner while it
 * runs, violet once done, red when it failed, grey without a result), its verb, its subject in
 * mono, its badge, and a quiet chevron; the whole line opens its body.
 */
export const CallLine = ({
  item,
  ended,
  open,
  onToggle,
}: {
  readonly item: ToolItem
  readonly ended: boolean
  readonly open: boolean
  readonly onToggle: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const { cwd } = useSessionFacts()
  const look = lookOf(item.use.tool, item.use.input, item.result, cwd)
  // A plugin's own words for its tool replace the raw name: its card's first, then the catalog's.
  const catalog = useAtomValue(catalogValueAtom)
  const label =
    useSlots().toolCards.get(item.use.tool)?.value.label ??
    daiveToolLabelOf(item.use.tool, catalog) ??
    undefined
  const state = callStateOf(item, ended)
  const Icon =
    state === "running"
      ? LoaderCircle
      : state === "asks"
        ? ShieldQuestionMark
        : TOOL_ICONS[look.kind]
  const status = t(STATE_LABEL[state])
  return (
    <div className="group/line flex min-w-0 items-center gap-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        title={`${status} · ${t("showCall")}`}
        className="group flex min-w-0 items-center gap-1.5 rounded-sm text-left text-small text-secondary focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Icon aria-hidden className={`size-3.5 shrink-0 ${STATE_ICON[state]}`} />
        {label === undefined ? (
          <span className={`shrink-0 ${state === "error" ? "text-danger" : ""}`}>
            {t(look.verb)}
          </span>
        ) : (
          <span className={`min-w-0 truncate ${state === "error" ? "text-danger" : ""}`}>
            <TextView text={label} />
          </span>
        )}
        {label !== undefined || look.subject === "" ? null : (
          <span
            className={`min-w-0 truncate text-primary/75 ${look.kind === "todos" ? "" : "font-mono"}`}
          >
            {look.subject}
          </span>
        )}
        {look.kind === "edit" ? (
          <EditBadge input={item.use.input} />
        ) : look.badge === null ? null : (
          <Badge badge={look.badge} />
        )}
        {state === "unfinished" ? (
          <span className="shrink-0 text-tertiary">{t("toolNoResult")}</span>
        ) : null}
        <span className="sr-only">{status}</span>
        <ChevronRight
          aria-hidden
          className={`size-3 shrink-0 text-disabled transition group-hover:text-secondary motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </button>
      <OpenFileInSide tool={item.use.tool} input={item.use.input} toolUse={item.use.id} />
    </div>
  )
}

/**
 * A subagent Claude sent (`Task`, `Agent`), as a card: "Subagent", what it was sent to do in
 * words, how it stands, and its report once it gave one, folded when long. What it did on the way
 * stays out of the conversation, as Claude Code keeps it.
 */
const SubagentCard = ({ item, ended }: { readonly item: ToolItem; readonly ended: boolean }) => {
  const t = useT(SessionsWebMessages)
  const hit = useContext(ShownHit) === item.seq
  const { cwd } = useSessionFacts()
  const look = lookOf(item.use.tool, item.use.input, item.result, cwd)
  const state = callStateOf(item, ended)
  const Icon =
    state === "running"
      ? LoaderCircle
      : state === "ok"
        ? CircleCheck
        : state === "error"
          ? CircleX
          : state === "asks"
            ? ShieldQuestionMark
            : CircleDashed
  return (
    <section
      data-seq={item.seq}
      aria-label={`${t("verbSubagent")} · ${look.subject}`}
      className={`flex min-w-0 flex-col gap-1.5 rounded-lg border border-default bg-sunken/40 px-3 py-2 text-small ${hit ? "ring-2 ring-focus/50 ring-offset-2 ring-offset-raised data-search-marked:ring-0 data-search-marked:ring-offset-0" : ""}`}
    >
      <header className="flex min-w-0 items-center gap-2">
        <Bot aria-hidden className="size-3.5 shrink-0 text-working-dot" />
        <span className="shrink-0 font-medium text-primary">{t("verbSubagent")}</span>
        <span className="min-w-0 truncate text-secondary">{look.subject}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-tertiary">
          <Icon aria-hidden className={`size-3.5 ${STATE_ICON[state]}`} />
          {t(STATE_LABEL[state])}
        </span>
      </header>
      {item.result === null || item.result.text.trim() === "" ? null : item.result.isError ? (
        <Output result={item.result} />
      ) : (
        <Markdown source={item.result.text} variant="compact" fold={{ maxHeight: 120 }} />
      )}
    </section>
  )
}

/**
 * A call of a tool: its line, and its body once opened (`open`, kept by its row). A plugin's
 * `toolCards` draws the body of its tools (and of any tool it chose to draw), under the same line.
 * Its request shows under it. A subagent is a card of its own. In a group (`grouped`), the line
 * sits in the group's box; the same node either way, so that a group that forms keeps it.
 */
export const ToolCard = ({
  item,
  ended,
  open,
  onToggle,
  grouped = null,
  id,
  children,
}: {
  readonly item: ToolItem
  readonly ended: boolean
  readonly open: boolean
  readonly onToggle: () => void
  /** In a group: whether it is the group's last call. */
  readonly grouped?: { readonly last: boolean } | null
  /** Its DOM id, for its group's header to name it. */
  readonly id?: string | undefined
  /** What shows under the call, open or not: its request card. */
  readonly children?: ReactNode
}) => {
  const custom = useSlots().toolCards.get(item.use.tool)
  const facts = useSessionFacts()
  const hit = useContext(ShownHit) === item.seq
  const kind = lookOf(item.use.tool, item.use.input, item.result, facts.cwd).kind
  if (kind === "subagent" && custom === undefined) {
    return (
      <div id={id} className="flex min-w-0 flex-col gap-1.5">
        <SubagentCard item={item} ended={ended} />
        {children === undefined || children === null ? null : <div>{children}</div>}
      </div>
    )
  }
  return (
    <div
      id={id}
      data-seq={item.seq}
      className={`min-w-0 ${grouped === null ? "" : `-mt-2.5 border-x border-default bg-sunken/40 px-2.5 pt-1 ${grouped.last ? "rounded-b-lg border-b pb-2" : ""}`} ${hit ? "rounded-sm ring-2 ring-focus/50 ring-offset-2 ring-offset-raised data-search-marked:ring-0 data-search-marked:ring-offset-0" : ""}`}
    >
      <CallLine item={item} ended={ended} open={open} onToggle={onToggle} />
      {item.result?.reload === undefined ? null : <ReloadChip note={item.result.reload} />}
      {open ? (
        <div className="mt-1.5 mb-1 ml-5">
          {custom?.value.card === undefined ? (
            <>
              <Body use={item.use} result={item.result} kind={kind} cwd={facts.cwd} />
              <CallDetails result={item.result} />
            </>
          ) : (
            <PluginBoundary plugin={custom.plugin}>
              <custom.value.card session={facts} use={item.use} result={item.result} />
            </PluginBoundary>
          )}
        </div>
      ) : null}
      {children === undefined || children === null ? null : (
        <div className="mt-1.5 ml-5">{children}</div>
      )}
    </div>
  )
}

/**
 * The header of three calls or more in a row: their tools' icons, "6 tools", how many failed and
 * what runs; its calls follow it while open (open while one runs, unless I closed it, and while the
 * search shows one of its calls).
 */
export const RunHeader = ({
  row,
  ended,
  controls,
  onToggle,
}: {
  readonly row: Extract<Row, { readonly kind: "run" }>
  readonly ended: boolean
  /** The DOM ids of its calls' rows. */
  readonly controls: string
  readonly onToggle: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const { cwd } = useSessionFacts()
  const { calls, failed, running, open } = row
  const live = running !== null && !ended
  const kinds = [
    ...new Set(calls.map((call) => lookOf(call.use.tool, call.use.input, call.result, cwd).kind)),
  ].slice(0, 5)
  const runningLook =
    running === null ? null : lookOf(running.use.tool, running.use.input, null, cwd)
  return (
    <div
      data-seqs={calls.map((call) => call.seq).join(" ")}
      className={`border border-default bg-sunken/40 ${open ? "rounded-t-lg border-b-0" : "rounded-lg"}`}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? controls : undefined}
        onClick={onToggle}
        title={t("showCalls")}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-small text-secondary focus-visible:outline-2 focus-visible:outline-focus"
      >
        <ChevronRight
          aria-hidden
          className={`size-3.5 shrink-0 text-tertiary transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
        <span className="flex shrink-0 items-center -space-x-0.5">
          {kinds.map((kind) => {
            const Icon = TOOL_ICONS[kind]
            return <Icon key={kind} aria-hidden className="size-3.5 text-working-dot" />
          })}
        </span>
        <span className="shrink-0 font-medium text-primary/80">
          {t("group", { count: calls.length })}
        </span>
        {failed === 0 ? null : (
          <span className="shrink-0 text-danger">· {t("groupFailed", { count: failed })}</span>
        )}
        {runningLook === null || !live ? null : (
          <span className="flex min-w-0 items-center gap-1.5">
            <LoaderCircle
              aria-hidden
              className="size-3 shrink-0 animate-spin text-working-dot motion-reduce:animate-none"
            />
            <span className="truncate">
              {t(runningLook.verb)} {runningLook.subject}
            </span>
          </span>
        )}
      </button>
    </div>
  )
}
