import {
  type Receipt,
  type Session,
  sessionWorkId,
  type Text,
  type WorkNode,
  workRefOf,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, ErrorState, IconButton, MiddleTruncate, TwoStepButton, toast } from "@daive/sdk/ui"
import {
  type Contributed,
  failureTextOf,
  hrefOf,
  PluginBoundary,
  type SessionPanel,
  WorkTree,
  workAtom,
  workReadAtom,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Copy, RotateCw, Square, X } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useMemo, useRef, useState } from "react"
import { workspacesAtom } from "../../../workspaces/index.ts"
import { stopWorkAtom } from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { compactionOf, editedFilesOf, usageOf } from "../../model/activityModel.ts"
import type { Item } from "../../model/conversationModel.ts"
import { OVERVIEW_SIDE } from "../../model/sideModel.ts"
import { ContextGauge } from "./ContextGauge.tsx"
import { useStopEverything } from "./useStopEverything.ts"

/** How many edited files the overview names before `+N more`. */
const FILES_SHOWN = 12

/** A section of the overview: an uppercase 11 px title, a count on its right, then what it holds. */
const Section = ({
  title,
  count,
  children,
}: {
  readonly title: ReactNode
  readonly count?: number | undefined
  readonly children: ReactNode
}) => (
  <section className="flex flex-col gap-2">
    <h3 className="flex items-center justify-between gap-2 text-caption font-medium tracking-wider text-tertiary uppercase">
      <span>{title}</span>
      {count === undefined ? null : <span className="tabular-nums">{count}</span>}
    </h3>
    {children}
  </section>
)

/**
 * « Stop everything »: Claude's answer and every task under way in the session, in two presses;
 * what could not be stopped is told. Quiet while nothing runs.
 */
export const StopEverything = ({ session }: { readonly session: string }) => {
  const t = useT(SessionsWebMessages)
  const { count, run } = useStopEverything(session)
  const [pending, setPending] = useState(false)
  return (
    <TwoStepButton
      label={t("overviewStopAll")}
      confirmLabel={t("overviewStopAllConfirm")}
      icon={Square}
      windowMs={3000}
      pending={pending}
      disabledReason={count === 0 ? t("overviewNothingToStop") : undefined}
      onConfirm={() => {
        setPending(true)
        void run()
          .then((refused) => {
            if (refused !== null) toast({ tone: "danger", title: <TextView text={refused} /> })
          })
          .finally(() => setPending(false))
      }}
    />
  )
}

/**
 * The session's overview, the core's own side (`o`): the work under way as a tree (the tasks and
 * what they started, each opening beside, each stopped in two presses) and « Stop everything », the files Claude
 * edited here (from the receipts of 18), its context and cost, the plugins' panels, and its details
 * (folder, workspace, ID). It draws its whole self, bar included; Escape closes it.
 */
export const OverviewSide = ({
  session,
  items,
  receipts,
  panels,
  onReveal,
  onOpenTask,
  onOpenRun,
  onChanges,
  onClose,
}: {
  readonly session: Session
  readonly items: ReadonlyArray<Item>
  readonly receipts: ReadonlyArray<Receipt>
  readonly panels: ReadonlyArray<Contributed<SessionPanel>>
  /** Shows the item `seq` in the conversation. */
  readonly onReveal: (seq: number) => void
  /** Opens a task of the session beside, in place of the overview. */
  readonly onOpenTask: (task: string) => void
  /** Opens a run Claude launched from the session beside, in place of the overview. */
  readonly onOpenRun?: ((run: string) => void) | undefined
  /** Opens the Changes tab; `null` for a session outside my workspaces. */
  readonly onChanges: (() => void) | null
  readonly onClose: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const f = useFormatters()
  const workspaces = useAtomValue(workspacesAtom)
  const stopWork = useAtomSet(stopWorkAtom, { mode: "promiseExit" })
  const root = useMemo(() => ({ _tag: "Session", id: session.id }) as const, [session.id])
  // The work that cannot be read says so here, with a way to read it again.
  const workRead = useAtomValue(workReadAtom(root))
  const readWorkAgain = useAtomRefresh(workAtom(root))
  const onStop = async (node: WorkNode): Promise<Text | null> =>
    failureTextOf(await stopWork({ payload: { id: node.id } }))
  const onSelect = (node: string) => {
    const ref = workRefOf(node)
    if (ref?._tag === "Task" && ref.session === session.id) onOpenTask(ref.task)
    else if (ref?._tag === "Run") onOpenRun?.(ref.id)
  }
  const usage = useMemo(() => usageOf(items), [items])
  const compaction = useMemo(() => compactionOf(items), [items])
  const edited = useMemo(() => editedFilesOf(receipts), [receipts])
  const underWay = session.status === "running" || session.status === "waiting"
  const workspace =
    session.workspace === null || !AsyncResult.isSuccess(workspaces)
      ? null
      : (workspaces.value.find((one) => one.id === session.workspace) ?? null)
  const copy = (value: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => toast({ title: t("copied"), tone: "success" }))
  }
  const box = useRef<HTMLElement>(null)
  // Over the conversation (a narrow page), what it shows there would stay hidden under it.
  const leave = () => {
    if (box.current?.closest("[data-covering]") != null) onClose()
  }
  const reveal = (seq: number) => {
    leave()
    onReveal(seq)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return
    event.preventDefault()
    onClose()
  }
  const fileCount = edited.files.length + edited.more
  const answerTime =
    usage.answerMs === null
      ? underWay
        ? t("usageUnderWay")
        : "—"
      : underWay
        ? `${f.duration(usage.answerMs)} · ${t("usageUnderWay")}`
        : f.duration(usage.answerMs)
  return (
    <aside
      ref={box}
      aria-label={t("overview")}
      data-testid="session-side"
      data-side={OVERVIEW_SIDE}
      onKeyDown={onKeyDown}
      className="flex h-full min-w-0 flex-col border-l border-subtle bg-canvas outline-hidden"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-body font-semibold text-primary">
          {t("overview")}
        </h2>
        <span title={t("overviewStopAllHint")} className="flex shrink-0">
          <StopEverything session={session.id} />
        </span>
        <IconButton size="sm" icon={X} label={t("overviewClose")} onClick={onClose} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
        <Section title={t("overviewWork")}>
          <div data-testid="overview-work">
            {workRead === "failed" ? (
              <ErrorState
                title={t("overviewWorkFailed")}
                secondary={
                  <Button size="sm" icon={RotateCw} onClick={readWorkAgain}>
                    {t("overviewWorkRetry")}
                  </Button>
                }
              />
            ) : (
              <WorkTree
                label={t("overviewWorkLabel")}
                root={root}
                under={sessionWorkId(session.id)}
                onSelect={onSelect}
                onStop={onStop}
              />
            )}
          </div>
        </Section>
        {fileCount === 0 ? null : (
          <Section title={t("overviewFiles")} count={fileCount}>
            <ul className="flex flex-col gap-0.5" data-testid="overview-files">
              {edited.files.slice(0, FILES_SHOWN).map((file) => (
                <li key={file.path}>
                  <button
                    type="button"
                    title={t("overviewShowEdit")}
                    onClick={() => reveal(file.seq)}
                    className="group flex w-full min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-left text-small hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <MiddleTruncate
                      text={file.path}
                      className="min-w-0 flex-1 font-mono text-mono-sm text-primary"
                    />
                    <span className="shrink-0 text-tertiary tabular-nums">
                      {t("overviewEdits", { count: file.edits })}
                    </span>
                    <ArrowUpRight
                      aria-hidden
                      className="size-3.5 shrink-0 text-tertiary group-hover:text-accent"
                    />
                  </button>
                </li>
              ))}
            </ul>
            {fileCount > FILES_SHOWN ? (
              <p className="text-small text-tertiary">
                {t("overviewFilesMore", {
                  count: fileCount - Math.min(FILES_SHOWN, edited.files.length),
                })}
              </p>
            ) : null}
            <p className="text-small text-secondary">
              {t("overviewFilesNote")}{" "}
              {onChanges === null ? null : (
                <button
                  type="button"
                  onClick={() => {
                    leave()
                    onChanges()
                  }}
                  className="rounded-sm text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {t("overviewSeeChanges")}
                </button>
              )}
            </p>
          </Section>
        )}
        <Section title={t("overviewCost")}>
          <ContextGauge context={session.context} />
          {compaction === null ? null : (
            <p className="text-small text-secondary" data-testid="overview-compaction">
              <TextView text={compaction} />
            </p>
          )}
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-small">
            <dt className="text-secondary">{t("usageCost")}</dt>
            <dd className="text-right text-primary tabular-nums">{f.usd(session.costUsd)}</dd>
            <dt className="text-secondary">{t("usageTime")}</dt>
            <dd className="text-right text-primary tabular-nums">{answerTime}</dd>
            <dt className="text-secondary">{t("usageAnswers")}</dt>
            <dd className="text-right text-primary tabular-nums">{usage.answers}</dd>
          </dl>
        </Section>
        {panels.map(({ plugin, value: panel }) => (
          <Section key={`${plugin}:${panel.id}`} title={text(panel.title)}>
            <PluginBoundary plugin={plugin}>
              <panel.component session={session} />
            </PluginBoundary>
          </Section>
        ))}
        <Section title={t("overviewDetails")}>
          <dl className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 text-small">
            <dt className="text-secondary">{t("folder")}</dt>
            <dd
              className="min-w-0 truncate font-mono text-mono-sm text-primary"
              title={session.cwd}
            >
              {session.cwd}
            </dd>
            <dd>
              <IconButton
                size="xs"
                icon={Copy}
                label={t("copyFolder")}
                onClick={() => copy(session.cwd)}
              />
            </dd>
            <dt className="text-secondary">{t("overviewWorkspace")}</dt>
            <dd className="col-span-2 min-w-0 truncate">
              {session.workspace === null ? (
                <span className="text-secondary">{t("outsideWorkspaces")}</span>
              ) : (
                <a
                  href={hrefOf(`/workspaces/${encodeURIComponent(session.workspace)}`)}
                  className="rounded-sm text-primary hover:text-accent focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {workspace?.name ?? session.workspace}
                </a>
              )}
            </dd>
            <dt className="text-secondary">{t("overviewId")}</dt>
            <dd className="min-w-0 truncate font-mono text-mono-sm text-primary" title={session.id}>
              {session.id}
            </dd>
            <dd>
              <IconButton
                size="xs"
                icon={Copy}
                label={t("copyId")}
                onClick={() => copy(session.id)}
              />
            </dd>
          </dl>
        </Section>
      </div>
    </aside>
  )
}
