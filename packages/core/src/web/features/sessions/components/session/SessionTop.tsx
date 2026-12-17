import {
  CORE_SOURCE,
  type Effort,
  type PermissionMode,
  type Session,
  type SessionOptions,
  type Text,
} from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  DocumentTitleContext,
  IconButton,
  Menu,
  RelativeTime,
  SegmentedControl,
  Select,
  toast,
} from "@daive/sdk/ui"
import { type Contributed, hrefOf, type SessionSide } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowLeft,
  ClipboardList,
  Copy,
  Cpu,
  Ellipsis,
  FileDiff,
  FilePen,
  FolderGit2,
  Gauge,
  GitBranch,
  LogOut,
  type LucideIcon,
  MessageSquare,
  ShieldQuestionMark,
  Workflow,
  Zap,
} from "lucide-react"
import { type ReactNode, useContext, useEffect, useState } from "react"
import { RunOriginChip } from "../../../runs/index.ts"
import { workspaceGitAtom, workspacesAtom, worktreeRouteOf } from "../../../workspaces/index.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { changesCountOf } from "../../model/activityModel.ts"
import {
  closeChoiceOf,
  DEFAULT_MODEL,
  EFFORT_LABELS,
  EFFORTS,
  MODELS,
  MODES,
  modelChoiceOf,
  modelOptionsOf,
  takesEffort,
} from "../../model/sessionsModel.ts"
import { CloseSessionDialog } from "../CloseSessionDialog.tsx"
import { SessionStatus } from "../SessionStatus.tsx"
import { SideToggles } from "./SessionSides.tsx"

const DEFAULT_EFFORT = "default"

/** Each mode's icon. */
export const MODE_ICONS: Readonly<Record<PermissionMode, LucideIcon>> = {
  default: ShieldQuestionMark,
  acceptEdits: FilePen,
  auto: Zap,
  plan: ClipboardList,
}

/** Model, effort and mode of a session, as selects with their icons. */
export const OptionsControls = ({
  session,
  onChange,
  mode = true,
  size = "md",
}: {
  readonly session: Session
  readonly onChange: (options: SessionOptions) => void
  /** Whether the mode is offered too; a plugin's panel offers model and effort only. */
  readonly mode?: boolean
  /** `sm` in a tile's header. */
  readonly size?: "sm" | "md"
}) => {
  const t = useT(SessionsWebMessages)
  const model = modelChoiceOf(session.model)
  // When a change applies: the answer under way keeps its own.
  const timing = session.status === "running" ? t("appliesNextWorking") : t("appliesNext")
  const effortTaken = takesEffort(model)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select<string>
        size={size}
        icon={Cpu}
        title={timing}
        aria-label={t("model")}
        value={model}
        onChange={(chosen) => onChange(modelOptionsOf(chosen))}
        options={[
          {
            value: DEFAULT_MODEL,
            label: t("modelDefault"),
            description: t("modelDefaultHint"),
          },
          ...MODELS.map((one) => ({ value: one.value, label: one.label })),
        ]}
      />
      <Select<Effort | typeof DEFAULT_EFFORT>
        size={size}
        icon={Gauge}
        title={effortTaken ? timing : t("effortNotTaken")}
        aria-label={t("effort")}
        disabled={!effortTaken}
        value={effortTaken ? (session.effort ?? DEFAULT_EFFORT) : DEFAULT_EFFORT}
        onChange={(effort) => onChange({ effort: effort === DEFAULT_EFFORT ? null : effort })}
        options={[
          { value: DEFAULT_EFFORT, label: t("effortDefaultLabel") },
          ...EFFORTS.map((effort) => ({
            value: effort,
            label: t("effortLabel", { effort: t(EFFORT_LABELS[effort]) }),
          })),
        ]}
      />
      {mode ? (
        <Select<PermissionMode>
          size={size}
          icon={MODE_ICONS[session.permissionMode]}
          title={timing}
          aria-label={t("mode")}
          value={session.permissionMode}
          onChange={(permissionMode) => onChange({ permissionMode })}
          options={MODES.map((mode) => ({
            value: mode.value,
            label: t(mode.label),
            description: t(mode.description),
            icon: MODE_ICONS[mode.value],
          }))}
        />
      ) : null}
    </div>
  )
}

/** The "3" changed files where the session works, as git says it now. */
const useChangesCount = (session: Session, workspace: string): number | null => {
  const git = useAtomValue(workspaceGitAtom(workspace))
  return changesCountOf(session, AsyncResult.isSuccess(git) ? git.value : null)
}

/** The Conversation | Changes switch, its count from the session's checkout. */
const TabSwitch = ({
  session,
  workspace,
  tab,
  onTab,
}: {
  readonly session: Session
  readonly workspace: string
  readonly tab: SessionTab
  readonly onTab: (tab: SessionTab) => void
}) => {
  const t = useT(SessionsWebMessages)
  const count = useChangesCount(session, workspace)
  // The count is the folder's, whoever changed it: said so on hover.
  return (
    <span title={count === null || count === 0 ? undefined : t("changesCountHint", { count })}>
      <SegmentedControl<SessionTab>
        size="md"
        aria-label={t("sessionTabs")}
        value={tab}
        onChange={onTab}
        options={[
          { value: "conversation", label: t("tabConversation"), icon: MessageSquare },
          {
            value: "changes",
            label: t("tabChanges"),
            icon: FileDiff,
            ...(count === null || count === 0 ? {} : { count }),
          },
        ]}
      />
    </span>
  )
}

export type SessionTab = "conversation" | "changes"

/**
 * Whether the session's origin only says that a run of the core opened it: the run's own chip
 * (`RunOriginChip`) says it better, so the origin is not shown twice.
 */
const originIsItsRun = (session: Session): boolean =>
  session.origin !== null &&
  session.run !== null &&
  session.origin.plugin === CORE_SOURCE &&
  session.origin.kind === "run"

/**
 * The top of a session's page: "← Sessions", the title and on its right the status and the model,
 * effort and mode; the origin line, with the run that opened it; what it works on; the folder
 * line; Close and the Conversation | Changes switch, when the session has them.
 */
export const SessionTop = ({
  session,
  onOptions,
  onClose,
  tab,
  onTab,
  sides = [],
  openSide = null,
  onToggleSide,
  worksOn,
}: {
  readonly session: Session
  readonly onOptions: (options: SessionOptions) => void
  readonly onClose: (worktree: "keep" | "remove") => Promise<Text | null>
  readonly tab: SessionTab
  readonly onTab: (tab: SessionTab) => void
  /** The plugins' sides this session has: a control each, beside the options. */
  readonly sides?: ReadonlyArray<Contributed<SessionSide>>
  readonly openSide?: string | null
  readonly onToggleSide?: (side: string) => void
  /** What the session works on (its merge request, its issue), under the origin line. */
  readonly worksOn?: ReactNode
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const format = useContext(DocumentTitleContext)
  const workspaces = useAtomValue(workspacesAtom)
  const [closing, setClosing] = useState(false)
  const { refused } = closeChoiceOf(session)
  useEffect(() => {
    document.title = format(session.title)
  }, [session.title, format])
  const workspace =
    session.workspace === null || !AsyncResult.isSuccess(workspaces)
      ? null
      : (workspaces.value.find((one) => one.id === session.workspace) ?? null)
  const copy = (value: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => toast({ title: t("copied"), tone: "success" }))
  }
  const modeWords = t(
    MODES.find((mode) => mode.value === session.permissionMode)?.label ?? "modeDefault",
  )
  const link =
    "rounded-sm transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
  return (
    <header className="flex flex-col gap-3 px-5 pt-8 sm:px-8 lg:px-12 lg:pt-12">
      <a
        href={hrefOf("/sessions")}
        className={`flex w-fit items-center gap-1.5 text-body text-secondary ${link}`}
      >
        <ArrowLeft aria-hidden className="size-4 shrink-0" />
        {t("title")}
      </a>
      {/* The title truncates; the controls keep their place on its right from 1024 px. */}
      <div className="flex flex-col gap-x-6 gap-y-2 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-col gap-1.5 lg:flex-1">
          <h1 className="min-w-0 truncate text-display text-primary" title={session.title}>
            {session.title}
          </h1>
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-secondary">
            {session.workspace === null ? (
              <span className="flex items-center gap-1">
                <FolderGit2 aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                {t("outsideWorkspaces")}
              </span>
            ) : (
              <a
                href={hrefOf(`/workspaces/${encodeURIComponent(session.workspace)}`)}
                className={`flex items-center gap-1 ${link}`}
              >
                <FolderGit2 aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                {workspace?.name ?? session.workspace}
              </a>
            )}
            {session.worktree === null ? null : (
              <>
                <span aria-hidden className="text-disabled">
                  ·
                </span>
                {session.workspace === null ? (
                  <span className="flex items-center gap-1 font-mono">
                    <GitBranch aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                    {session.worktree.branch}
                  </span>
                ) : (
                  <a
                    href={hrefOf(worktreeRouteOf(session.workspace, session.worktree.branch))}
                    className={`flex items-center gap-1 font-mono ${link}`}
                  >
                    <GitBranch aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                    {session.worktree.branch}
                  </a>
                )}
              </>
            )}
            {session.origin === null || originIsItsRun(session) ? null : (
              <>
                <span aria-hidden className="text-disabled">
                  ·
                </span>
                {session.origin.href === undefined ? (
                  <span className="flex items-center gap-1">
                    <Workflow aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                    {session.origin.label ?? t("originRun")}
                  </span>
                ) : (
                  <a
                    href={hrefOf(session.origin.href)}
                    className={`flex items-center gap-1 ${link}`}
                  >
                    <Workflow aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                    {session.origin.label ?? t("originRun")}
                  </a>
                )}
              </>
            )}
            {session.run === null ? null : (
              <>
                <span aria-hidden className="text-disabled">
                  ·
                </span>
                <RunOriginChip run={session.run} />
              </>
            )}
            {/* A session that never had a message: its status says "New", once. */}
            {session.started ? (
              <>
                <span aria-hidden className="text-disabled">
                  ·
                </span>
                <RelativeTime at={session.updatedAt} />
              </>
            ) : null}
            {session.costUsd > 0 ? (
              <>
                <span aria-hidden className="text-disabled">
                  ·
                </span>
                <span className="text-tertiary tabular-nums">{f.usd(session.costUsd)}</span>
              </>
            ) : null}
          </p>
          {worksOn}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 pt-1">
          <SessionStatus session={session} />
          <OptionsControls session={session} onChange={onOptions} />
          {onToggleSide === undefined ? null : (
            <SideToggles sides={sides} open={openSide} onToggle={onToggleSide} />
          )}
          <Menu
            align="end"
            trigger={<IconButton size="md" icon={Ellipsis} label={t("more")} />}
            items={[
              { key: "id", label: t("copyId"), icon: Copy, onSelect: () => copy(session.id) },
              {
                key: "folder",
                label: t("copyFolder"),
                icon: Copy,
                onSelect: () => copy(session.cwd),
              },
              { type: "separator", key: "sep" },
              {
                key: "close",
                label: t("closeSession"),
                icon: LogOut,
                tone: "danger",
                disabledReason: refused === null ? undefined : t(refused),
                onSelect: () => setClosing(true),
              },
            ]}
          />
        </div>
      </div>
      <p className="min-w-0 text-small text-secondary">
        {t("folder")} <span className="font-mono break-all text-primary/80">{session.cwd}</span>
        <span className="text-tertiary"> · {t("modeWords", { mode: modeWords })}</span>
      </p>
      {session.worktree?.owned === true || session.workspace !== null ? (
        <div className="flex flex-wrap items-center gap-2">
          {session.worktree?.owned === true ? (
            <Button
              size="md"
              variant="ghost"
              icon={LogOut}
              disabledReason={refused === null ? undefined : t(refused)}
              onClick={() => setClosing(true)}
            >
              {t("close")}
            </Button>
          ) : null}
          {session.workspace === null ? null : (
            <TabSwitch session={session} workspace={session.workspace} tab={tab} onTab={onTab} />
          )}
        </div>
      ) : null}
      <CloseSessionDialog
        session={session}
        open={closing}
        onOpenChange={setClosing}
        onClose={onClose}
        onReview={() => onTab("changes")}
      />
    </header>
  )
}
