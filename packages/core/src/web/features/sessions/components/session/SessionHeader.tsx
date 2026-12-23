import { CORE_SOURCE, type Session, type SessionOptions, type Text } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { IconButton, Menu, SegmentedControl, Tooltip, toast, useDocumentTitle } from "@daive/sdk/ui"
import { type Contributed, hrefOf, type SessionSide } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowLeft,
  Copy,
  Ellipsis,
  FileDiff,
  FolderGit2,
  GitBranch,
  LogOut,
  MessageSquare,
  PanelRight,
  Workflow,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { ClashChip } from "../../../radar/index.ts"
import { RunOriginChip } from "../../../runs/index.ts"
import { workspaceGitAtom, workspacesAtom, worktreeRouteOf } from "../../../workspaces/index.ts"
import { nowTitleAtom } from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { changesCountOf } from "../../model/activityModel.ts"
import { closeChoiceOf } from "../../model/sessionsModel.ts"
import type { Turn } from "../../model/turnsModel.ts"
import { CloseSessionDialog } from "../CloseSessionDialog.tsx"
import { SessionStatus } from "../SessionStatus.tsx"
import { ContextMeter } from "./ContextMeter.tsx"
import { DensitySwitch } from "./DensitySwitch.tsx"
import { OptionsButton } from "./OptionsButton.tsx"
import { SideToggles, useFileSide } from "./SessionSides.tsx"
import { SearchField, type SearchState, TurnsMenu } from "./TurnsMenu.tsx"

export type SessionTab = "conversation" | "changes"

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
    <span
      className="shrink-0"
      title={count === null || count === 0 ? undefined : t("changesCountHint", { count })}
    >
      <SegmentedControl<SessionTab>
        size="sm"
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

/**
 * Whether the session's origin only says that a run of the core opened it: the run's own chip
 * (`RunOriginChip`) says it better, so the origin is not shown twice.
 */
const originIsItsRun = (session: Session): boolean =>
  session.origin !== null &&
  session.run !== null &&
  session.origin.plugin === CORE_SOURCE &&
  session.origin.kind === "run"

const LINK =
  "flex min-w-0 items-center gap-1 rounded-sm transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"

/**
 * Where the session works, on the header's second line: its branch (a worktree's page), else its
 * workspace; then the origin that opened it and its run, and its clash with another worktree.
 */
const Where = ({ session }: { readonly session: Session }) => {
  const t = useT(SessionsWebMessages)
  const workspaces = useAtomValue(workspacesAtom)
  const workspace =
    session.workspace === null || !AsyncResult.isSuccess(workspaces)
      ? null
      : (workspaces.value.find((one) => one.id === session.workspace) ?? null)
  const branch = session.worktree?.branch ?? null
  // The card's Open shows the file in the side that takes files, when the page has one.
  const fileSide = useFileSide()
  return (
    <span className="flex min-w-0 items-center gap-3 text-small text-secondary">
      {branch !== null ? (
        session.workspace === null ? (
          <span className="flex min-w-0 items-center gap-1 font-mono" title={branch}>
            <GitBranch aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            <span className="truncate">{branch}</span>
          </span>
        ) : (
          <a
            href={hrefOf(worktreeRouteOf(session.workspace, branch))}
            title={branch}
            className={`${LINK} font-mono`}
          >
            <GitBranch aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            <span className="truncate">{branch}</span>
          </a>
        )
      ) : session.workspace === null ? (
        <span className="flex min-w-0 items-center gap-1">
          <FolderGit2 aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <span className="truncate">{t("outsideWorkspaces")}</span>
        </span>
      ) : (
        <a href={hrefOf(`/workspaces/${encodeURIComponent(session.workspace)}`)} className={LINK}>
          <FolderGit2 aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <span className="truncate">{workspace?.name ?? session.workspace}</span>
        </a>
      )}
      {session.origin === null || originIsItsRun(session) ? null : session.origin.href ===
        undefined ? (
        <span className="flex min-w-0 items-center gap-1">
          <Workflow aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <span className="truncate">{session.origin.label ?? t("originRun")}</span>
        </span>
      ) : (
        <a href={hrefOf(session.origin.href)} className={LINK}>
          <Workflow aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <span className="truncate">{session.origin.label ?? t("originRun")}</span>
        </a>
      )}
      {session.run === null ? null : <RunOriginChip run={session.run} />}
      <ClashChip session={session.id} openFile={fileSide?.open} />
    </span>
  )
}

/**
 * The top of a session's page, full width in two lines (44 + 36 px), no card in a card. Line 1:
 * back to the sessions, the title, its status; then the model, effort and mode, how full the
 * context is and the cost, the sides' icons (the overview's first) and the menu (copy, close).
 * Line 2: the Conversation | Changes switch, what it works on, where it works and what opened it;
 * on its right the turns and the search, which turns the line into its field. Under 576 px of its
 * own width, the words give way to their icons and the second line keeps the tabs and the tools.
 */
export const SessionHeader = ({
  session,
  onOptions,
  onClose,
  tab,
  onTab,
  sides = [],
  openSide = null,
  onToggleSide,
  overviewOpen,
  onToggleOverview,
  worksOn,
  turns,
  onPickTurn,
  search,
}: {
  readonly session: Session
  readonly onOptions: (options: SessionOptions) => void
  readonly onClose: (worktree: "keep" | "remove") => Promise<Text | null>
  readonly tab: SessionTab
  readonly onTab: (tab: SessionTab) => void
  /** The plugins' sides this session has: an icon each. */
  readonly sides?: ReadonlyArray<Contributed<SessionSide>>
  readonly openSide?: string | null
  readonly onToggleSide: (side: string) => void
  readonly overviewOpen: boolean
  readonly onToggleOverview: () => void
  /** What the session works on (its merge request, its issue). */
  readonly worksOn?: ReactNode
  readonly turns: ReadonlyArray<Turn>
  readonly onPickTurn: (key: string) => void
  readonly search: SearchState
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const [closing, setClosing] = useState(false)
  const { refused } = closeChoiceOf(session)
  // The tab says where the session stands, as the line « Now » does: `Needs me · Sign the webhooks`.
  const word = useAtomValue(nowTitleAtom(session.id))
  const say = useText()
  useDocumentTitle(
    word === null ? session.title : t("documentTitle", { word: say(word), title: session.title }),
  )
  const copy = (value: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => toast({ title: t("copied"), tone: "success" }))
  }
  const reading = tab === "conversation"
  return (
    <header
      data-testid="session-header"
      className="@container relative z-20 flex shrink-0 flex-col border-b border-default bg-canvas"
    >
      <div className="page-corner-3 flex h-11 min-w-0 items-center gap-2 pl-3">
        <IconButton
          size="sm"
          icon={ArrowLeft}
          label={t("backToSessions")}
          href={hrefOf("/sessions")}
        />
        <h1 className="min-w-0 flex-1 truncate text-title text-primary" title={session.title}>
          {session.title}
        </h1>
        <span className="flex shrink-0 items-center @max-[36rem]:hidden">
          <SessionStatus session={session} still />
        </span>
        <span className="hidden shrink-0 items-center @max-[36rem]:flex">
          <SessionStatus session={session} iconOnly still />
        </span>
        <span className="ml-2 flex min-w-0 shrink items-center gap-1 @max-[36rem]:ml-0">
          <OptionsButton session={session} onChange={onOptions} />
          <ContextMeter context={session.context} />
          {session.costUsd > 0 ? (
            <Tooltip content={t("usageCost")}>
              <span
                // biome-ignore lint/a11y/noNoninteractiveTabindex: the tooltip says what the amount is.
                tabIndex={0}
                className="shrink-0 rounded-md px-1 text-small text-secondary tabular-nums focus-visible:outline-2 focus-visible:outline-focus @max-[36rem]:hidden"
              >
                <span className="sr-only">{t("usageCost")} </span>
                {f.usd(session.costUsd)}
              </span>
            </Tooltip>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          <IconButton
            size="sm"
            icon={PanelRight}
            pressed={overviewOpen}
            shortcut="O"
            data-testid="session-overview-toggle"
            label={overviewOpen ? t("overviewClose") : t("overviewOpen")}
            onClick={onToggleOverview}
          />
          <SideToggles sides={sides} open={openSide} onToggle={onToggleSide} />
          <Menu
            align="end"
            trigger={<IconButton size="sm" icon={Ellipsis} label={t("more")} />}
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
        </span>
      </div>
      <div className="page-corner-3 flex h-9 min-w-0 items-center gap-3 pl-3">
        {reading && search.open ? (
          <SearchField search={search} searchable={turns.length > 0} />
        ) : (
          <>
            {session.workspace === null ? null : (
              <TabSwitch session={session} workspace={session.workspace} tab={tab} onTab={onTab} />
            )}
            <span className="flex h-full min-w-0 flex-1 items-center gap-3 overflow-hidden @max-[36rem]:hidden">
              {worksOn}
              <Where session={session} />
            </span>
            {reading ? (
              <span className="ml-auto flex shrink-0 items-center gap-1">
                <TurnsMenu turns={turns} onPick={onPickTurn} align="end" />
                <DensitySwitch place="page" />
                <SearchField search={search} searchable={turns.length > 0} />
              </span>
            ) : null}
          </>
        )}
      </div>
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
