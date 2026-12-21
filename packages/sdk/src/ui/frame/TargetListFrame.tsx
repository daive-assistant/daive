import { ExternalLink, Inbox, Info, LayoutList, SearchX, X } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useRef } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { type TextOrNode, useWords } from "../internal/text.tsx"
import { useWidth } from "../internal/useWidth.ts"
import { EmptyState } from "../layout/EmptyState.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import { FilterButton } from "../primitives/FilterButton.tsx"
import { SearchField } from "../primitives/SearchField.tsx"
import { Tabs } from "../primitives/Tabs.tsx"
import { TONE_DOT_BG, TONE_DOT_TEXT } from "../primitives/tones.ts"
import type { LucideIcon, Tone } from "../types.ts"
import { type ShownCap, shownCapOf } from "./shownCap.ts"
import { ViewNav, ViewSwitcher } from "./ViewNav.tsx"

/** A view of a kind ("My merge requests", "To review"), as `ViewInfo` declares it. */
export interface FrameView {
  readonly id: string
  readonly label: TextOrNode
  readonly count?: number | undefined
}

/** A stage of a view, as `StageInfo` declares it, with how many rows it holds now. */
export interface FrameStage {
  readonly id: string
  readonly label: TextOrNode
  /** The sentence that says what puts a row in it: shown under the stages for the current one. */
  readonly rule?: TextOrNode
  readonly tone: Tone
  /** The stage's icon, in its tone (v0's tabs); a dot in its tone without one. */
  readonly icon?: LucideIcon | undefined
  /** Rows of this stage wait for me: their count stands out. */
  readonly attention?: boolean | undefined
  /** Null while unknown. */
  readonly count: number | null
  /** What to say when it is empty: "Nothing to review.". */
  readonly empty?: TextOrNode
}

export interface ViewTabsProps {
  readonly views: ReadonlyArray<FrameView>
  readonly value: string
  readonly onChange: (id: string) => void
  readonly "aria-label"?: string | undefined
  readonly className?: string | undefined
}

/** The views of a kind, as tabs with their counts. */
export const ViewTabs = ({ views, value, onChange, className, ...aria }: ViewTabsProps) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  return (
    <Tabs
      value={value}
      onChange={onChange}
      aria-label={aria["aria-label"] ?? t("views")}
      items={views.map((view) => ({ value: view.id, label: words(view.label), count: view.count }))}
      className={className}
    />
  )
}

/** A view as a row of tabs: its label at the left, "All" and its stages. */
export interface FrameGroup {
  readonly view: FrameView
  /** The count of "All": the rows of the view the filters leave. */
  readonly all: number | null
  readonly stages: ReadonlyArray<FrameStage>
  /** Its blocks counted in the whole view: the views' column lists them under its stages. */
  readonly blocks?: ReadonlyArray<FrameStage> | undefined
  /** At the end of the view's row: "Notify me", "Remove". */
  readonly controls?: ReactNode
}

export interface StageTabsProps {
  readonly groups: ReadonlyArray<FrameGroup>
  readonly view: string
  /** Null: every stage of the view. */
  readonly stage: string | null
  /** One click to any tab of any view. */
  readonly onChange: (view: string, stage: string | null) => void
  /** After the last view: "Add a view". */
  readonly after?: ReactNode
  readonly className?: string | undefined
}

/** The tone of a stage tab, chosen: v0's tinted wash and inset ring. */
const ACTIVE: Readonly<Record<Tone, string>> = {
  neutral: "bg-sunken text-primary ring-strong",
  working: "bg-working-soft text-working ring-working-line",
  waiting: "bg-waiting-soft text-waiting ring-waiting-line",
  warning: "bg-warning-soft text-warning ring-warning-line",
  success: "bg-success-soft text-success ring-success-line",
  danger: "bg-danger-soft text-danger ring-danger-line",
  info: "bg-info-soft text-info ring-info-line",
}

/**
 * The views of a kind and their stages, v0's: one row per view, its label in small capitals at
 * the left, then "All" and a tab per stage with its icon in its tone, its label and its count;
 * the chosen tab on its tone's wash. The stage's rule is its tooltip. Each row is a tab list:
 * arrows move along it.
 */
export const StageTabs = ({ groups, view, stage, onChange, after, className }: StageTabsProps) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, group: FrameGroup) => {
    const ids: ReadonlyArray<string | null> = [null, ...group.stages.map((one) => one.id)]
    const index = group.view.id === view ? ids.indexOf(stage) : -1
    const step =
      event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowLeft"
          ? -1
          : event.key === "Home"
            ? "first"
            : event.key === "End"
              ? "last"
              : null
    if (step === null) return
    event.preventDefault()
    const next =
      step === "first"
        ? 0
        : step === "last"
          ? ids.length - 1
          : (Math.max(0, index) + step + ids.length) % ids.length
    onChange(group.view.id, ids[next] ?? null)
    event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus()
  }
  return (
    <div className={cx("flex min-w-0 flex-col gap-2", className)}>
      {groups.map((group) => {
        const label = words(group.view.label)
        const tabs: ReadonlyArray<{ id: string | null; stage: FrameStage | null }> = [
          { id: null, stage: null },
          ...group.stages.map((one) => ({ id: one.id, stage: one })),
        ]
        return (
          <div key={group.view.id} className="flex flex-col gap-1.5 xl:flex-row xl:items-start">
            <span
              aria-hidden
              className="shrink-0 text-[11px] font-semibold tracking-wider text-tertiary uppercase xl:w-36 xl:pt-2"
            >
              {label}
            </span>
            <div
              role="tablist"
              aria-label={typeof label === "string" ? label : t("stages")}
              onKeyDown={(event) => onKeyDown(event, group)}
              className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible"
            >
              {tabs.map(({ id, stage: one }) => {
                const selected = group.view.id === view && id === stage
                const tone = one?.tone ?? "neutral"
                const Icon = one?.icon ?? (one === null ? LayoutList : undefined)
                const count = one === null ? group.all : one.count
                const rule = one?.rule === undefined ? undefined : words(one.rule)
                return (
                  <button
                    key={id ?? "\u0000all"}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected || (id === null && group.view.id !== view) ? 0 : -1}
                    title={typeof rule === "string" ? rule : undefined}
                    onClick={() => onChange(group.view.id, id)}
                    className={cx(
                      "inline-flex h-control-md shrink-0 items-center gap-2 rounded-lg px-3 text-body font-medium whitespace-nowrap",
                      "ring-1 ring-inset transition-colors duration-fast",
                      selected
                        ? ACTIVE[tone]
                        : "text-secondary ring-transparent hover:bg-hover hover:text-primary",
                      focusRing,
                    )}
                  >
                    {Icon === undefined ? (
                      <span aria-hidden className={cx("size-2 rounded-full", TONE_DOT_BG[tone])} />
                    ) : (
                      <Icon
                        aria-hidden
                        className={cx(
                          "size-4 shrink-0",
                          one === null ? "text-tertiary" : TONE_DOT_TEXT[tone],
                        )}
                      />
                    )}
                    {one === null ? t("allStages") : words(one.label)}
                    {count === null ? null : (
                      <span
                        className={cx(
                          "min-w-5 rounded-md px-1 text-center text-small tabular-nums",
                          selected
                            ? "bg-raised/80"
                            : one?.attention === true && count > 0
                              ? "bg-accent text-accent-fg font-semibold"
                              : "bg-sunken text-tertiary",
                        )}
                      >
                        {count}
                        {one?.attention === true && count > 0 ? (
                          <span className="sr-only">{`, ${t("waitsForMe")}`}</span>
                        ) : null}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            {group.controls === undefined ? null : (
              <div className="flex shrink-0 items-center gap-2 xl:ml-auto xl:pt-1">
                {group.controls}
              </div>
            )}
          </div>
        )
      })}
      {after === undefined ? null : <div className="flex items-center xl:pl-36">{after}</div>}
    </div>
  )
}

export interface ShownCapNoteProps {
  readonly cap: ShownCap
  /** Where the source shows everything: "See on GitLab". */
  readonly more?: { readonly href: string; readonly label: ReactNode } | undefined
  readonly className?: string | undefined
}

/** How many rows are shown, honestly: "500 of 812 shown · See on GitLab". */
export const ShownCapNote = ({ cap, more, className }: ShownCapNoteProps) => {
  const t = useT(ComponentsMessages)
  const text =
    cap.kind === "capped"
      ? t("shownCapped", { shown: cap.shown, total: cap.total })
      : cap.kind === "atLeast"
        ? t("shownAtLeast", { shown: cap.shown })
        : cap.kind === "matches"
          ? t("shownMatches", { count: cap.count, of: cap.of })
          : null
  if (text === null) return null
  return (
    <p
      role="status"
      className={cx(
        "flex flex-wrap items-center gap-x-1.5 text-small text-secondary tabular-nums",
        className,
      )}
    >
      <span>{text}</span>
      {more === undefined || cap.kind === "matches" ? null : (
        <>
          <span aria-hidden>·</span>
          <a
            href={more.href}
            target="_blank"
            rel="noreferrer"
            className={cx(
              "inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline",
              focusRing,
              "rounded-sm",
            )}
          >
            {more.label}
            <ExternalLink aria-hidden className="size-3" />
            <span className="sr-only">{t("newTab")}</span>
          </a>
        </>
      )}
    </p>
  )
}

export interface StageEmptyProps {
  /** The stage's own sentence; without, a plain "Nothing here for now.". */
  readonly sentence?: TextOrNode
  /** A text filter emptied it: say so, and offer to clear it. */
  readonly filtered?: boolean | undefined
  readonly onClearFilter?: (() => void) | undefined
  readonly className?: string | undefined
}

/** An empty stage: its own sentence, or that the filter hides everything. */
export const StageEmpty = ({
  sentence,
  filtered = false,
  onClearFilter,
  className,
}: StageEmptyProps) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  return (
    <div className={cx("flex flex-col items-center gap-2 px-4 py-10 text-center", className)}>
      {filtered ? <SearchX aria-hidden className="size-5 text-tertiary" /> : null}
      <p className="text-body text-secondary">
        {filtered ? t("filterNoMatch") : sentence === undefined ? t("stageEmpty") : words(sentence)}
      </p>
      {filtered && onClearFilter !== undefined ? (
        <Button size="sm" variant="ghost" onClick={onClearFilter}>
          {t("clearFilter")}
        </Button>
      ) : null}
    </div>
  )
}

export interface ActivityBadgeViewProps {
  /** What runs on this target now: `working` pulses. */
  readonly tone: Tone
  /** "2 sessions", "Waiting for my answer". */
  readonly label: string
  /** What it says, as an icon in the tone, in place of the dot. */
  readonly icon?: LucideIcon | undefined
  /** A longer sentence, shown on hover (why a run is held). */
  readonly title?: string | undefined
  readonly onClick?: (() => void) | undefined
  readonly className?: string | undefined
}

/**
 * What Daive does on a row's target: drawn by the core in each row's activity slot,
 * never by a plugin. A dot and its words. The look only: the SDK's `ActivityBadge` gives it its data.
 */
export const ActivityBadgeView = ({
  tone,
  label,
  icon: Icon,
  title,
  onClick,
  className,
}: ActivityBadgeViewProps) => {
  const body = (
    <>
      {Icon !== undefined ? (
        <Icon aria-hidden className={cx("size-3 shrink-0", TONE_DOT_TEXT[tone])} />
      ) : (
        <span aria-hidden className="relative inline-flex size-1.5 shrink-0">
          {tone === "working" ? (
            <span
              className={cx(
                "absolute inset-0 rounded-full opacity-60 motion-safe:animate-ping",
                TONE_DOT_BG[tone],
              )}
            />
          ) : null}
          <span className={cx("relative size-1.5 rounded-full", TONE_DOT_BG[tone])} />
        </span>
      )}
      <span className="truncate">{label}</span>
    </>
  )
  const look = cx(
    "inline-flex h-5 max-w-full items-center gap-1.5 rounded-md bg-neutral-soft px-1.5 text-caption font-medium text-secondary ring-1 ring-neutral-line ring-inset",
    className,
  )
  return onClick === undefined ? (
    <span className={look} title={title}>
      {body}
    </span>
  ) : (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cx(look, "hover:text-primary hover:ring-strong", focusRing)}
    >
      {body}
    </button>
  )
}

export interface FrameRowProps {
  readonly children: ReactNode
  /** The activity slot, on the right: an `ActivityBadgeView`, or nothing. */
  readonly activity?: ReactNode
  readonly className?: string | undefined
}

/**
 * A row of a target list: the plugin's row, and the core's activity slot on the right, as wide as
 * what it shows (nothing, most of the time), so that the row's own actions reach the row's edge.
 */
export const FrameRow = ({ children, activity, className }: FrameRowProps) => (
  <div className={cx("flex min-w-0 items-center gap-3", className)}>
    <div className="min-w-0 flex-1">{children}</div>
    {/* `empty:hidden`: an activity badge that shows nothing takes no room, gap included. */}
    <div className="flex shrink-0 justify-end empty:hidden">{activity}</div>
  </div>
)

/** Where the frame is narrower than this, its views' column folds into a menu. */
const COLUMN_ROOM = 960

export interface TargetListFrameViewProps {
  /**
   * `tabs`: the views as rows of stage tabs above the list, the blocks as red filters of the
   * stage. `sidebar`: the views in a column at the left, each with its stages and its blocks (a
   * place each), and above the list only the text filter and the plugin's controls.
   */
  readonly layout?: "tabs" | "sidebar" | undefined
  readonly groups: ReadonlyArray<FrameGroup>
  readonly view: string
  readonly stage: string | null
  readonly onSelect: (view: string, stage: string | null) => void
  /** After the views' rows: "Add a view". */
  readonly afterViews?: ReactNode
  /** What holds a row back whatever its stage, as red filters of the stage ("Conflict 1"). */
  readonly blocks?: ReadonlyArray<FrameStage> | undefined
  readonly block?: string | null | undefined
  readonly onBlock?: ((id: string | null) => void) | undefined
  /** The current stage's rule, said under the controls. */
  readonly rule?: TextOrNode
  /** The current stage's empty sentence. */
  readonly empty?: TextOrNode
  readonly filter: string
  readonly onFilterChange: (filter: string) => void
  readonly filterPlaceholder: string
  /** Rows of the stage, the source's total and its cap, the rows the filters leave. */
  readonly loaded: number
  readonly total: number | null
  readonly cap?: number | undefined
  readonly matching?: number | null | undefined
  readonly more?: ShownCapNoteProps["more"]
  /** After the text filter: the plugin's own controls (project, reviewer…). */
  readonly toolbar?: ReactNode
  /** At the end of the blocks' line: a toggle, a reset. */
  readonly extras?: ReactNode
  /** At the right of the rule's line: the sort. */
  readonly sort?: ReactNode
  /** Clears every filter, when the rows are filtered away. */
  readonly onClearFilters?: (() => void) | undefined
  /** The rows; when there are none, the stage's empty sentence is shown instead. */
  readonly children?: ReactNode
  readonly className?: string | undefined
}

/**
 * The frame of every target list, v0's: the views as rows of stage tabs, the text filter
 * and the plugin's controls, the blocks as red filters, the stage's rule with how many the filters
 * leave and the sort, then the rows or the stage's empty sentence. Presentational: the SDK's
 * `TargetListFrame` wires the data.
 */
export const TargetListFrameView = ({
  layout = "tabs",
  groups,
  view,
  stage,
  onSelect,
  afterViews,
  blocks = [],
  block = null,
  onBlock,
  rule,
  empty,
  filter,
  onFilterChange,
  filterPlaceholder,
  loaded,
  total,
  cap,
  matching,
  more,
  toolbar,
  extras,
  sort,
  onClearFilters,
  children,
  className,
}: TargetListFrameViewProps) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  const shown = shownCapOf({ loaded, total, cap, matching: matching ?? null })
  const filtered = matching !== null && matching !== undefined
  const none = (filtered ? matching : loaded) === 0
  const shownBlocks = blocks.filter((one) => (one.count ?? 0) > 0 || one.id === block)
  const root = useRef<HTMLDivElement>(null)
  const width = useWidth(root)
  const ruleLine = (spacing: string) => (
    <div className={cx("flex flex-wrap items-center gap-x-3 gap-y-2", spacing)}>
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-1.5 gap-y-1 text-small text-secondary">
        {rule === undefined ? null : (
          <p className="flex min-w-0 items-start gap-1.5" aria-live="polite">
            <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
            <span className="sr-only">{`${t("stageRule")} `}</span>
            <span>{words(rule)}</span>
          </p>
        )}
        <ShownCapNote cap={shown} more={more} />
      </div>
      {layout === "sidebar" ? null : sort}
    </div>
  )
  const body = none ? (
    <EmptyState
      icon={filtered ? SearchX : Inbox}
      title={filtered ? t("filterNoMatch") : empty === undefined ? t("stageEmpty") : words(empty)}
      secondary={
        filtered && onClearFilters !== undefined ? (
          <Button size="sm" variant="ghost" icon={X} onClick={onClearFilters}>
            {t("clearFilters")}
          </Button>
        ) : undefined
      }
    />
  ) : (
    children
  )
  if (layout === "sidebar") {
    // Measured before it is drawn: the column, the common case, until the width says otherwise.
    const column = width === null || width >= COLUMN_ROOM
    const navigation = {
      groups,
      view,
      stage,
      block,
      // A stage leaves the block: the block is a place of its own here, not a filter.
      onSelect: (nextView: string, nextStage: string | null) => {
        onSelect(nextView, nextStage)
        if (block !== null) onBlock?.(null)
      },
      onSelectBlock: (nextView: string, nextBlock: string) => {
        if (nextView !== view || stage !== null) onSelect(nextView, null)
        onBlock?.(nextBlock)
      },
      after: afterViews,
    }
    return (
      <div ref={root} className={cx("flex min-w-0 items-start gap-6", className)}>
        {column ? (
          // In sight while the list scrolls, under the page's sticky header (`Page`); its own
          // scroll when it is taller than the page.
          <aside className="sticky top-[calc(var(--page-header-height,0px)+1rem)] -mx-1 max-h-[calc(var(--page-frame-height,100dvh)-var(--page-header-height,0px)-5rem)] w-58 shrink-0 overflow-y-auto overscroll-contain px-1 py-0.5">
            <ViewNav {...navigation} />
          </aside>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* The text filter, wide, the sort at the end; the plugin's controls under them. */}
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {column ? null : <ViewSwitcher {...navigation} />}
            <SearchField
              value={filter}
              onChange={onFilterChange}
              placeholder={filterPlaceholder}
              pageSearch
              size="sm"
              className="w-full min-w-0 sm:w-auto sm:max-w-md sm:flex-1"
            />
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {filtered && onClearFilters !== undefined ? (
                <Button size="sm" variant="ghost" icon={X} onClick={onClearFilters}>
                  {t("clearFilters")}
                </Button>
              ) : null}
              {sort}
            </div>
          </div>
          {toolbar === undefined && extras === undefined ? null : (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {toolbar}
              {extras}
            </div>
          )}
          {ruleLine("mb-3 min-h-5")}
          {/*
           * `list`: what the rows can measure themselves on, the views' column set aside. Named,
           * and around the rows only: their own unnamed queries keep their nearest container.
           */}
          <div className="@container/list min-w-0">{body}</div>
        </div>
      </div>
    )
  }
  return (
    <div className={cx("flex min-w-0 flex-col", className)}>
      <StageTabs
        groups={groups}
        view={view}
        stage={stage}
        onChange={onSelect}
        after={afterViews}
        className="mb-6"
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchField
          value={filter}
          onChange={onFilterChange}
          placeholder={filterPlaceholder}
          pageSearch
          size="sm"
          className="w-full sm:w-64"
        />
        {toolbar}
      </div>
      {/* Its line stays while the kind has blocks, even with none now: the rows do not jump. */}
      {shownBlocks.length === 0 && extras === undefined && onBlock === undefined ? null : (
        <div className="mb-3 flex min-h-control-md flex-wrap items-center gap-2">
          {shownBlocks.length === 0 ? (
            onBlock === undefined ? null : (
              <span className="text-small text-tertiary">
                {t("blocks")} {t("noBlocks")}
              </span>
            )
          ) : (
            <>
              <span className="text-small text-tertiary">{t("blocks")}</span>
              {shownBlocks.map((one) => (
                <FilterButton
                  key={one.id}
                  danger
                  icon={one.icon}
                  label={words(one.label)}
                  count={one.count ?? undefined}
                  active={one.id === block}
                  onClick={() => onBlock?.(one.id === block ? null : one.id)}
                />
              ))}
            </>
          )}
          {extras}
        </div>
      )}
      {ruleLine("mb-4")}
      {body}
    </div>
  )
}
