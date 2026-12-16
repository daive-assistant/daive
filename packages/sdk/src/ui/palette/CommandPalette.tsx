import { Command } from "cmdk"
import { ChevronRight, CircleExclamationPoint, Search, X } from "lucide-react"
import { Dialog as RadixDialog } from "radix-ui"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { Highlight } from "../data/Highlight.tsx"
import type { Range } from "../data/highlightRanges.ts"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Kbd, KeyCombo } from "../primitives/Kbd.tsx"
import { Skeleton } from "../primitives/Skeleton.tsx"
import type { LucideIcon } from "../types.ts"

/**
 * One row of the palette: a thing to open or an action to run. A plugin gives its results as the
 * SDK's `PaletteItem`; the app turns them into these.
 */
export interface CommandPaletteItem {
  /** Unique in the palette. */
  readonly id: string
  readonly label: string
  /** Where the query matched the label: the caller ranks, the palette only shows. */
  readonly ranges?: ReadonlyArray<Range> | undefined
  readonly icon?: LucideIcon | undefined
  /** In place of `icon`, a node of its own: a session's or a run's status icon, in its tone. */
  readonly leading?: ReactNode
  /** The second line: its state and place ("team/api!42 · Conflicting"). */
  readonly detail?: ReactNode
  /** Where the query matched `detail`, when it is a string. */
  readonly detailRanges?: ReadonlyArray<Range> | undefined
  /** On the right: its kind, when its group does not say it already ("MR" among "Recent"). */
  readonly meta?: ReactNode
  /** On the right, in the accent: "recommended here". */
  readonly tag?: ReactNode
  /** Its own shortcut, shown on the right. */
  readonly shortcut?: string | undefined
  /** → opens its actions (`onActions`); a chevron says so. */
  readonly hasActions?: boolean | undefined
  /** Shown but not runnable, and why. */
  readonly disabledReason?: ReactNode
  /** Shown but not runnable, its reason said once for its group (`PaletteGroup.note`). */
  readonly disabled?: boolean | undefined
  readonly onSelect: () => void
}

/** A group of rows, as the caller found them; a source still searching or failed says so. */
export interface PaletteGroup {
  readonly id: string
  readonly heading: ReactNode
  readonly items: ReadonlyArray<CommandPaletteItem>
  readonly state?: "ready" | "loading" | { readonly error: ReactNode } | undefined
  /**
   * One line under the heading, said once for the rows below it: why they cannot run ("No workspace follows team/web."), rather than the same reason under each of them.
   */
  readonly note?: ReactNode
  /** More results than shown: "See all N results". */
  readonly more?: { readonly count: number; readonly onShow: () => void } | undefined
}

export interface CommandPaletteProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly query: string
  readonly onQueryChange: (query: string) => void
  /** Already filtered and ranked by the caller, in the order to show. */
  readonly groups: ReadonlyArray<PaletteGroup>
  readonly placeholder?: string | undefined
  /** A mode set by a prefix (`>` commands, `?` help): a chip before the field; Backspace clears it. */
  readonly prefix?: { readonly label: ReactNode; readonly onClear: () => void } | undefined
  /** The item whose actions are shown: a chip; ←, Backspace on an empty field and Esc go back. */
  readonly trail?: ReactNode
  readonly onBack?: (() => void) | undefined
  /** → on a row with actions. */
  readonly onActions?: ((item: CommandPaletteItem) => void) | undefined
  /** Under "Nothing matches", how to find more: "Type > for commands". */
  readonly emptyHint?: ReactNode
  /** Before anything is typed and nothing is shown. */
  readonly idle?: ReactNode
  /**
   * In the footer, v0's notes: what is still searched ("Still searching: GitLab."), what did not
   * answer ("No answer: GitLab.").
   */
  readonly notes?: ReactNode
}

/**
 * The command palette: a field and grouped rows in a dialog, 640 px wide at 12 % of
 * the height. The caller searches and ranks; the palette shows, moves (↑↓), opens (↵), goes into
 * a row's actions (→) and back (←, Esc), and says how many rows it shows.
 */
/** The keys that move the selection through the rows. */
const MOVES = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"])

export const CommandPalette = ({
  open,
  onOpenChange,
  query,
  onQueryChange,
  groups,
  placeholder,
  prefix,
  trail,
  onBack,
  onActions,
  emptyHint,
  idle,
  notes,
}: CommandPaletteProps) => {
  const t = useT(ComponentsMessages)
  const input = useRef<HTMLInputElement | null>(null)
  const items = useMemo(() => groups.flatMap((group) => group.items), [groups])
  const ids = items.map((item) => item.id).join("\u0000")
  const [selected, setSelected] = useState("")
  const inTrail = trail !== undefined && trail !== null
  const busy = groups.some((group) => group.state === "loading")
  const runnable = items.filter((item) => !isDisabled(item))
  // → only says it when a row has actions to open, and never inside a row's actions.
  const withActions = onActions !== undefined && !inTrail && items.some((item) => item.hasActions)

  // Until I move the selection myself (arrows, pointer), the first row is selected, also when a
  // slower source adds rows above the one selected; a new query or submenu starts over.
  const moved = useRef(false)
  useEffect(() => {
    moved.current = false
  }, [query, inTrail])
  useEffect(() => {
    if (!moved.current || !items.some((item) => item.id === selected))
      setSelected(items[0]?.id ?? "")
  }, [ids])

  const current = items.find((item) => item.id === selected)

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className={cx(
            "fixed inset-0 z-50 bg-scrim backdrop-blur-[2px]",
            "data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out",
          )}
        />
        <RadixDialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            input.current?.focus()
          }}
          onEscapeKeyDown={(event) => {
            if (inTrail && onBack !== undefined) {
              event.preventDefault()
              onBack()
            }
          }}
          className={cx(
            "fixed top-[12vh] left-1/2 z-50 flex w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 flex-col",
            "overflow-hidden rounded-2xl border border-default bg-overlay text-primary shadow-2xl outline-hidden dark:border-strong",
            "data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out",
          )}
        >
          <RadixDialog.Title className="sr-only">{t("paletteTitle")}</RadixDialog.Title>
          <Command
            label={t("paletteTitle")}
            shouldFilter={false}
            loop
            value={selected}
            onValueChange={setSelected}
            className="flex min-h-0 flex-col"
            onPointerMove={(event) => {
              if (event.target instanceof Element && event.target.closest("[cmdk-item]") !== null)
                moved.current = true
            }}
            onKeyDown={(event) => {
              const empty = query === ""
              if (MOVES.has(event.key)) moved.current = true
              if (
                event.key === "ArrowRight" &&
                current?.hasActions === true &&
                onActions !== undefined
              ) {
                const caretAtEnd =
                  input.current === null || input.current.selectionStart === query.length
                if (caretAtEnd) {
                  event.preventDefault()
                  onActions(current)
                }
              } else if (event.key === "ArrowLeft" && empty && inTrail && onBack !== undefined) {
                event.preventDefault()
                onBack()
              } else if (event.key === "Backspace" && empty) {
                if (inTrail && onBack !== undefined) {
                  event.preventDefault()
                  onBack()
                } else if (prefix !== undefined) {
                  event.preventDefault()
                  prefix.onClear()
                }
              }
            }}
          >
            <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-default px-4">
              <Search aria-hidden className="size-4 shrink-0 text-tertiary" />
              {inTrail ? <TrailChip onBack={onBack}>{trail}</TrailChip> : null}
              {prefix === undefined ? null : (
                <span className="inline-flex h-6 shrink-0 items-center rounded-md bg-accent-soft px-2 text-small font-medium text-primary">
                  {prefix.label}
                </span>
              )}
              <Command.Input
                ref={input}
                value={query}
                onValueChange={onQueryChange}
                placeholder={placeholder ?? t("palettePlaceholder")}
                className="h-full min-w-0 flex-1 bg-transparent text-body text-primary outline-hidden placeholder:text-tertiary"
              />
              {query === "" ? null : (
                <button
                  type="button"
                  aria-label={t("clearSearch")}
                  onClick={() => {
                    onQueryChange("")
                    input.current?.focus()
                  }}
                  className={cx(
                    "inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-tertiary hover:bg-hover hover:text-primary",
                    focusRing,
                  )}
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              )}
            </div>
            <Command.List className="max-h-[min(36rem,calc(100dvh-14vh-2rem-6rem))] overflow-y-auto overscroll-contain p-1.5 [&_[cmdk-list-sizer]]:flex [&_[cmdk-list-sizer]]:flex-col">
              {groups.map((group) => (
                <PaletteSection key={group.id} group={group} />
              ))}
              {/* A source that failed says so in its group; the others still found nothing. */}
              {items.length === 0 && !busy ? (
                query.trim() === "" ? (
                  idle === undefined ? null : (
                    <div className="px-3 py-6 text-center text-small text-secondary">{idle}</div>
                  )
                ) : (
                  <div className="flex flex-col items-center gap-1 px-3 py-8 text-center">
                    <p className="text-body text-primary">
                      {t("paletteNoMatch", { query: query.trim() })}
                    </p>
                    {emptyHint === undefined ? null : (
                      <p className="text-small text-secondary">{emptyHint}</p>
                    )}
                  </div>
                )
              ) : null}
            </Command.List>
            <footer className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-default px-4 py-2.5 text-caption text-secondary">
              <Hint keys={["↑", "↓"]}>{t("hintChoose")}</Hint>
              <Hint keys={["↵"]}>{t("hintOpen")}</Hint>
              {withActions ? <Hint keys={["→"]}>{t("hintActions")}</Hint> : null}
              <Hint keys={["esc"]}>{inTrail ? t("hintBack") : t("hintClose")}</Hint>
              {notes === undefined || notes === null ? null : (
                <span className="inline-flex min-w-0 items-center gap-2 text-caption">{notes}</span>
              )}
              <span role="status" className="ml-auto tabular-nums">
                {busy
                  ? t("searching")
                  : query.trim() === ""
                    ? null
                    : t("paletteCount", { n: runnable.length })}
              </span>
            </footer>
          </Command>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}

const blocked = (reason: ReactNode) => reason !== undefined && reason !== null && reason !== ""
const isDisabled = (item: CommandPaletteItem) =>
  item.disabled === true || blocked(item.disabledReason)

const Hint = ({
  keys,
  children,
}: {
  readonly keys: ReadonlyArray<string>
  readonly children: ReactNode
}) => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden className="inline-flex gap-0.5">
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </span>
    {children}
  </span>
)

const TrailChip = ({
  onBack,
  children,
}: {
  readonly onBack: (() => void) | undefined
  readonly children: ReactNode
}) => {
  const t = useT(ComponentsMessages)
  return (
    <span className="inline-flex h-6 max-w-[40%] shrink-0 items-center gap-1 rounded-md border border-default bg-raised pr-1 pl-2 text-small text-primary">
      <span className="truncate">{children}</span>
      {onBack === undefined ? null : (
        <button
          type="button"
          aria-label={t("hintBack")}
          onClick={onBack}
          className={cx(
            "inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-tertiary hover:text-primary",
            focusRing,
          )}
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
    </span>
  )
}

const HEADING =
  "[&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:h-7 [&_[cmdk-group-heading]]:items-end [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-tertiary [&_[cmdk-group-heading]]:uppercase"

const ROW = cx(
  "flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-body text-primary select-none",
  "data-[selected=true]:bg-hover",
  "data-[disabled=true]:cursor-not-allowed data-[disabled=true]:text-disabled",
)

const PaletteSection = ({ group }: { readonly group: PaletteGroup }) => {
  const t = useT(ComponentsMessages)
  const failed = typeof group.state === "object" ? group.state.error : null
  const hasNote = group.note !== undefined && group.note !== null && group.note !== ""
  if (group.items.length === 0 && group.state !== "loading" && failed === null && !hasNote)
    return null
  return (
    // Its own value: cmdk reads one from the heading otherwise, and a note's group has none.
    <Command.Group
      value={group.id}
      heading={group.heading ?? undefined}
      className={cx("not-first:mt-1", HEADING)}
    >
      {hasNote ? (
        <div className="flex items-start gap-3 px-2.5 py-1.5 text-small text-secondary">
          <CircleExclamationPoint aria-hidden className="mt-0.5 size-4 shrink-0 text-waiting-dot" />
          <span className="min-w-0">{group.note}</span>
        </div>
      ) : null}
      {group.items.map((item) => (
        <PaletteRow key={item.id} item={item} />
      ))}
      {group.state === "loading" ? (
        <div aria-hidden className="flex h-9 items-center gap-2.5 px-2.5">
          <Skeleton className="size-4 rounded-sm" />
          <Skeleton className="h-3 w-48" />
          <Skeleton className="ml-auto h-3 w-16" />
        </div>
      ) : null}
      {failed === null ? null : (
        <div className="flex h-9 items-center gap-2.5 px-2.5 text-small text-secondary">
          <CircleExclamationPoint aria-hidden className="size-4 shrink-0 text-tertiary" />
          {failed}
        </div>
      )}
      {group.more === undefined ? null : (
        <Command.Item
          value={`${group.id}\u0000more`}
          onSelect={group.more.onShow}
          className={cx(ROW, "text-small text-secondary data-[selected=true]:text-primary")}
        >
          <span className="size-4 shrink-0" />
          {t("paletteShowAll", { n: group.more.count })}
        </Command.Item>
      )}
    </Command.Group>
  )
}

const PaletteRow = ({ item }: { readonly item: CommandPaletteItem }) => {
  const Icon = item.icon
  const isBlocked = blocked(item.disabledReason)
  const off = isDisabled(item)
  return (
    <Command.Item value={item.id} disabled={off} onSelect={item.onSelect} className={ROW}>
      {item.leading !== undefined && item.leading !== null ? (
        <span className="flex size-4 shrink-0 items-center justify-center">{item.leading}</span>
      ) : Icon === undefined ? (
        <span className="size-4 shrink-0" />
      ) : (
        <Icon
          aria-hidden
          className={cx("size-4 shrink-0", off ? "text-disabled" : "text-secondary")}
        />
      )}
      {/* v0's two lines: the label, then what tells it apart ("Waiting for me · api"). */}
      <span className="flex min-w-0 flex-1 flex-col">
        <Highlight text={item.label} ranges={item.ranges ?? []} className="truncate font-medium" />
        {item.detail === undefined || item.detail === null || item.detail === "" ? null : (
          <span className={cx("truncate text-small", off ? "text-disabled" : "text-secondary")}>
            {typeof item.detail === "string" && (item.detailRanges?.length ?? 0) > 0 ? (
              <Highlight text={item.detail} ranges={item.detailRanges ?? []} />
            ) : (
              item.detail
            )}
          </span>
        )}
        {isBlocked ? (
          <span className="truncate text-small text-waiting">{item.disabledReason}</span>
        ) : null}
      </span>
      {item.tag === undefined || item.tag === null ? null : (
        <span className="shrink-0 text-caption font-medium text-accent">{item.tag}</span>
      )}
      {item.meta === undefined || item.meta === null ? null : (
        <span className="shrink-0 text-caption text-tertiary">{item.meta}</span>
      )}
      {item.shortcut === undefined ? null : <KeyCombo keys={item.shortcut} className="shrink-0" />}
      {item.hasActions === true ? (
        <ChevronRight aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      ) : null}
    </Command.Item>
  )
}
