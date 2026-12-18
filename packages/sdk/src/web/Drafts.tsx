import { Check, CircleAlert, FilePen, GitCompareArrows, PenLine, Trash2 } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import type { DraftSummary } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import {
  Banner,
  Button,
  ErrorState,
  Page,
  RelativeTime,
  SkeletonText,
  Spinner,
  StatusDot,
  TwoStepButton,
} from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { hrefOf } from "./router.tsx"
import { SessionDock, type SessionDockProps } from "./SessionDock.tsx"
import { makeSaveQueue } from "./saveQueue.ts"

/** The body of a docked page: its own scroll, a page's padding, a container for its layout. */
const DockedBody = ({ children }: { readonly children: ReactNode }) => (
  <div className="@container h-full min-h-0 overflow-y-auto overscroll-contain">
    <div className="flex min-w-0 flex-col gap-6 px-5 pt-6 pb-12 sm:px-8 lg:px-10">{children}</div>
  </div>
)

export interface DockedPageProps {
  /** A `PageHeader` (`sticky={false}`): above the editor and the dock. */
  readonly header: ReactNode
  /** The session docked on the right; `null` shows the editor alone (a read-only thing). */
  readonly dock: Omit<SessionDockProps, "children" | "className"> | null
  readonly children: ReactNode
}

/**
 * An editor page with its author's session docked on the right: the header across, the editor
 * scrolling on its own (an `@container`: `EditorLayout responsive="container"`), the
 * conversation beside it, resizable and foldable. One frame for every editor that docks Claude.
 */
export const DockedPage = ({ header, dock, children }: DockedPageProps) => (
  <Page width="fill" header={header}>
    {dock === null ? (
      <div className="min-w-0 flex-1">
        <DockedBody>{children}</DockedBody>
      </div>
    ) : (
      <SessionDock {...dock} className="h-full min-w-0 flex-1">
        <DockedBody>{children}</DockedBody>
      </SessionDock>
    )}
  </Page>
)

export interface DraftsSectionProps {
  readonly drafts: ReadonlyArray<DraftSummary>
  /** Where "Resume" leads, a route (`/p/<plugin>/d/<id>`). */
  readonly routeOf: (id: string) => string
  readonly onDiscard: (id: string) => void
  /** What its origin says, in the plugin's words ("From the Review template"); `null`: nothing. */
  readonly originOf?: ((origin: string) => string | null) | undefined
  /** The icon of the thing (a bot); a pen without one. */
  readonly icon?: typeof FilePen | undefined
  readonly testId?: string | undefined
  /** The drafts are being read for the first time: a skeleton instead of nothing. */
  readonly loading?: boolean | undefined
  /** Why the drafts could not be read, and never were: an error instead of "no drafts". */
  readonly failure?: ReactNode | undefined
  /** Whether Claude is in a turn in the draft `id`: its row says so. */
  readonly writing?: ((id: string) => boolean) | undefined
}

/**
 * "Claude is writing": a session of an author is in a turn in what it is shown beside (a draft, a
 * file of mine), a pulsing dot and the words.
 */
export const ClaudeWriting = () => {
  const t = useT(SdkWebMessages)
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-caption font-medium text-secondary">
      <StatusDot tone="working" pulse label="" size={6} />
      {t("drafts.writing")}
    </span>
  )
}

/**
 * "Drafts" on an editor's list page: what I started and did not save yet (Claude may still be
 * writing in it), the latest first, to resume or throw away. Nothing when there is none; a
 * skeleton while they are read, and the error when they could not be.
 */
export const DraftsSection = ({
  drafts,
  routeOf,
  onDiscard,
  originOf,
  icon: Icon = PenLine,
  testId,
  loading = false,
  failure,
  writing,
}: DraftsSectionProps) => {
  const t = useT(SdkWebMessages)
  if (drafts.length === 0 && (loading || failure != null)) {
    return (
      <section
        aria-labelledby="drafts-title"
        data-testid={testId ?? "drafts"}
        className="flex flex-col gap-2"
      >
        <h2 id="drafts-title" className="text-body font-semibold text-primary">
          {t("drafts.title")}
        </h2>
        {failure != null ? (
          <ErrorState title={t("drafts.loadFailed")} message={failure} />
        ) : (
          <SkeletonText lines={2} />
        )}
      </section>
    )
  }
  if (drafts.length === 0) return null
  return (
    <section
      aria-labelledby="drafts-title"
      data-testid={testId ?? "drafts"}
      className="flex flex-col gap-2"
    >
      <div className="flex items-baseline gap-2">
        <h2 id="drafts-title" className="text-body font-semibold text-primary">
          {t("drafts.title")}
        </h2>
        <span className="rounded-full bg-tint-amber px-1.5 text-[11px] font-medium tabular-nums text-tint-amber-fg">
          {drafts.length}
        </span>
        <p className="hidden min-w-0 truncate text-small text-tertiary sm:block">
          {t("drafts.description")}
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-subtle overflow-hidden rounded-xl border border-dashed border-strong bg-raised">
        {drafts.map((draft) => {
          const title = draft.title?.trim() || t("drafts.untitled")
          const origin = draft.origin === null ? null : (originOf?.(draft.origin) ?? null)
          return (
            <li
              key={draft.id}
              data-testid={`draft-${draft.id}`}
              className="group flex min-h-row items-center gap-3 px-3 py-2 transition-colors hover:bg-hover"
            >
              <span className="relative flex size-7 shrink-0 items-center justify-center rounded-lg bg-tint-amber text-tint-amber-fg">
                <Icon aria-hidden className="size-4" />
                <span
                  aria-hidden
                  className="absolute -right-0.5 -bottom-0.5 flex size-3.5 items-center justify-center rounded-full bg-raised ring-1 ring-default"
                >
                  <FilePen className="size-2.5 text-secondary" />
                </span>
              </span>
              <a
                href={hrefOf(routeOf(draft.id))}
                className="flex min-w-0 flex-1 flex-col rounded-sm focus-visible:outline-2 focus-visible:outline-focus"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={
                      draft.title?.trim()
                        ? "truncate font-medium text-primary group-hover:underline"
                        : "truncate font-medium text-secondary italic group-hover:underline"
                    }
                  >
                    {title}
                  </span>
                  {origin === null ? null : (
                    <span className="hidden shrink-0 rounded-md bg-sunken px-1.5 py-0.5 text-[11px] text-secondary ring-1 ring-subtle ring-inset sm:inline">
                      {origin}
                    </span>
                  )}
                  {writing?.(draft.id) === true ? <ClaudeWriting /> : null}
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-caption text-tertiary">
                  <span className="shrink-0">
                    {t("drafts.changed")} <RelativeTime at={draft.changedAt} />
                  </span>
                  {draft.detail?.trim() ? (
                    <>
                      <span aria-hidden>·</span>
                      <span className="truncate">{draft.detail}</span>
                    </>
                  ) : null}
                </span>
              </a>
              <Button variant="secondary" size="sm" href={hrefOf(routeOf(draft.id))}>
                {t("drafts.resume")}
              </Button>
              <TwoStepButton
                label={t("drafts.discardOf", { title })}
                confirmLabel={t("drafts.discardConfirm")}
                icon={Trash2}
                iconOnly
                windowMs={4000}
                onConfirm={() => onDiscard(draft.id)}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Where a draft's autosave stands (`useAutosave`). */
export type AutosaveState = "idle" | "pending" | "saving" | "saved" | "failed"

/** How long a queued write waits at most for the editor to render again. */
const SETTLE_AT_MOST = 1000

/**
 * Saves what an editor holds a moment after the last change (`delay`, 600 ms by default), while
 * `dirty`: a draft Claude reads as I type. `key` is what changes with the value (its JSON).
 * `save` resolves `true` once written. Only the latest change is written; a change during a
 * write waits for it and for the editor to render again, so that it writes with the base that
 * write moved (`makeSaveQueue`). A change not written yet is written when the editor goes
 * (another page) or the tab is hidden or closed (`pagehide`).
 */
export const useAutosave = ({
  key,
  dirty,
  save,
  delay = 600,
}: {
  readonly key: string
  readonly dirty: boolean
  readonly save: () => Promise<boolean>
  readonly delay?: number
}): { readonly state: AutosaveState; readonly flush: () => Promise<boolean> } => {
  const [state, setState] = useState<AutosaveState>("idle")
  // What the writes said last: what the state goes back to when a change stops waiting unwritten.
  const reported = useRef<AutosaveState>("idle")
  const saveRef = useRef(save)
  saveRef.current = save
  // The renders committed, counted, and who waits for the next one: a queued write starts once
  // the editor rendered what the write before it moved (its base), with the save of that render.
  const commits = useRef(0)
  const endedAt = useRef(0)
  const waiters = useRef<Array<() => void>>([])
  const gone = useRef(false)
  const release = () => {
    const now = waiters.current
    waiters.current = []
    for (const resolve of now) resolve()
  }
  useEffect(() => {
    commits.current += 1
    release()
  })
  const [queue] = useState(() =>
    makeSaveQueue({
      write: () => saveRef.current(),
      settle: () =>
        gone.current || commits.current > endedAt.current
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              waiters.current.push(resolve)
              setTimeout(resolve, SETTLE_AT_MOST)
            }),
      report: (step) => {
        if (step !== "saving") endedAt.current = commits.current
        reported.current = step
        setState(step)
      },
    }),
  )
  // A change waits a moment for the next one; `pending` while it waits. One that has nothing left
  // to write before its moment (taken back, or held by the editor) says no more that it saves.
  const pending = useRef(false)
  useEffect(() => {
    if (!dirty) {
      if (pending.current) setState(reported.current)
      pending.current = false
      return
    }
    setState("pending")
    pending.current = true
    const timer = setTimeout(() => {
      pending.current = false
      void queue.flush()
    }, delay)
    return () => clearTimeout(timer)
  }, [key, dirty, delay, queue])
  // What waits is written when the editor goes, or the tab is hidden or closed.
  useEffect(() => {
    gone.current = false
    const now = () => {
      if (!pending.current) return
      pending.current = false
      void queue.flush()
    }
    window.addEventListener("pagehide", now)
    return () => {
      window.removeEventListener("pagehide", now)
      gone.current = true
      now()
      release()
    }
  }, [queue])
  return { state, flush: queue.flush }
}

/**
 * The draft's word in an editor's header: "Draft", and where its autosave stands ("Kept on disk",
 * "Saving", "Not saved"), its icon telling it with the word, never the color alone. `unborn`: a
 * new draft that nothing has made yet ("Kept from my first change").
 */
export const DraftStatus = ({ state }: { readonly state: AutosaveState | "unborn" }) => {
  const t = useT(SdkWebMessages)
  return (
    <span className="inline-flex items-center gap-2 text-small">
      <span className="inline-flex items-center gap-1 rounded-md bg-tint-amber px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-tint-amber-fg uppercase">
        <FilePen aria-hidden className="size-3" />
        {t("draft.badge")}
      </span>
      <span role="status" className="inline-flex items-center gap-1 text-secondary">
        {state === "saving" || state === "pending" ? (
          <>
            <Spinner size={14} className="text-tertiary" />
            {t("draft.saving")}
          </>
        ) : state === "failed" ? (
          <span className="inline-flex items-center gap-1 text-danger">
            <CircleAlert aria-hidden className="size-3.5" />
            {t("draft.failed")}
          </span>
        ) : state === "unborn" ? (
          <>
            <PenLine aria-hidden className="size-3.5 text-tertiary" />
            {t("draft.unborn")}
          </>
        ) : (
          <>
            <Check aria-hidden className="size-3.5 text-success-dot" />
            {t("draft.kept")}
          </>
        )}
      </span>
    </span>
  )
}

/**
 * The file changed under my unsaved edits (Claude wrote, or another tab): take its version, or
 * keep mine and write it over.
 */
export const DraftConflictBanner = ({
  onTakeTheirs,
  onKeepMine,
}: {
  readonly onTakeTheirs: () => void
  readonly onKeepMine: () => void
}) => {
  const t = useT(SdkWebMessages)
  return (
    <Banner
      tone="waiting"
      icon={GitCompareArrows}
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onTakeTheirs}>
            {t("draft.takeTheirs")}
          </Button>
          <Button variant="ghost" size="sm" onClick={onKeepMine}>
            {t("draft.keepMine")}
          </Button>
        </>
      }
    >
      {t("draft.conflict")}
    </Banner>
  )
}
