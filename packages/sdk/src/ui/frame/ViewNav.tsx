import { ChevronDown, LayoutList } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useId, useState } from "react"
import { cx, focusRing, focusRingInset } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { useWords } from "../internal/text.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Popover } from "../overlay/Popover.tsx"
import { TONE_DOT_BG, TONE_DOT_TEXT } from "../primitives/tones.ts"
import type { Tone } from "../types.ts"
import type { FrameGroup, FrameStage } from "./TargetListFrame.tsx"

/** A place of a view the column lists: "All", a stage, or a block. */
type Place =
  | { readonly kind: "all"; readonly id: null }
  | { readonly kind: "stage"; readonly id: string; readonly stage: FrameStage }
  | { readonly kind: "block"; readonly id: string; readonly stage: FrameStage }

const placesOf = (group: FrameGroup): ReadonlyArray<Place> => [
  { kind: "all", id: null },
  ...group.stages.map((stage): Place => ({ kind: "stage", id: stage.id, stage })),
  ...(group.blocks ?? []).map((stage): Place => ({ kind: "block", id: stage.id, stage })),
]

export interface ViewNavProps {
  readonly groups: ReadonlyArray<FrameGroup>
  readonly view: string
  /** Null: every stage of the view. */
  readonly stage: string | null
  /** The block shown, a place of its view beside its stages; null for none. */
  readonly block: string | null
  /** "All" (`null`) or a stage of a view. */
  readonly onSelect: (view: string, stage: string | null) => void
  /** A block of a view. */
  readonly onSelectBlock: (view: string, block: string) => void
  /** After the last view: "New view". */
  readonly after?: ReactNode
  /**
   * `auto`: an arrow key shows the place it moves to (the column beside the list); `manual`: it
   * moves the focus only, Enter shows it (the column in a menu, which closes on a choice).
   */
  readonly activation?: "auto" | "manual" | undefined
  readonly className?: string | undefined
}

const isChosen = (
  place: Place,
  group: FrameGroup,
  view: string,
  stage: string | null,
  block: string | null,
): boolean =>
  group.view.id === view &&
  (place.kind === "block"
    ? place.id === block
    : block === null && (place.kind === "all" ? stage === null : place.id === stage))

/** The count of a place: a pill when it waits for me, red when it blocks, grey otherwise. */
const Count = ({ place, count }: { readonly place: Place; readonly count: number | null }) => {
  const t = useT(ComponentsMessages)
  if (count === null) return null
  const waiting = place.kind !== "all" && place.stage.attention === true && count > 0
  if (waiting && place.kind === "stage") {
    return (
      <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-caption leading-5 font-semibold text-accent-fg tabular-nums">
        {count}
        <span className="sr-only">{`, ${t("waitsForMe")}`}</span>
      </span>
    )
  }
  return (
    <span
      className={cx(
        "min-w-5 text-right text-small tabular-nums",
        place.kind === "block" && count > 0 ? "font-semibold text-danger" : "text-tertiary",
      )}
    >
      {count}
    </span>
  )
}

/**
 * The views of a kind as a column, the way a mail client lists its folders: each view under its
 * name in small capitals (with its controls: "Notify me", edit, remove), then "All", its
 * stages with their icon in their tone and their count, and what blocks it, in red, under
 * "Blocked by". The place shown stands out as the app's sidebar entry does. Each view is a
 * vertical tab list: the arrow keys move along it.
 */
export const ViewNav = ({
  groups,
  view,
  stage,
  block,
  onSelect,
  onSelectBlock,
  after,
  activation = "auto",
  className,
}: ViewNavProps) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  const id = useId()
  const choose = (group: FrameGroup, place: Place) =>
    place.kind === "block"
      ? onSelectBlock(group.view.id, place.id)
      : onSelect(group.view.id, place.id)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, group: FrameGroup) => {
    const places = placesOf(group)
    const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")]
    const index = tabs.indexOf(document.activeElement as HTMLElement)
    const step =
      event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowUp"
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
          ? places.length - 1
          : (Math.max(0, index) + step + places.length) % places.length
    const place = places[next]
    if (place !== undefined && activation === "auto") choose(group, place)
    tabs[next]?.focus()
  }
  return (
    <nav aria-label={t("views")} className={cx("flex min-w-0 flex-col gap-5", className)}>
      {groups.map((group, index) => {
        const label = words(group.view.label)
        const headId = `${id}-${index}`
        const places = placesOf(group)
        const chosenHere = places.some((place) => isChosen(place, group, view, stage, block))
        const firstBlock = places.findIndex((place) => place.kind === "block")
        return (
          <section key={group.view.id} aria-labelledby={headId} className="flex flex-col gap-1">
            <div className="flex min-h-7 items-center gap-1 pr-0.5 pl-2.5">
              <h2
                id={headId}
                title={typeof label === "string" ? label : undefined}
                className="min-w-0 flex-1 truncate text-caption font-semibold tracking-wider text-tertiary uppercase"
              >
                {label}
              </h2>
              {group.controls === undefined ? null : (
                <div className="flex shrink-0 items-center gap-0.5">{group.controls}</div>
              )}
            </div>
            <div
              role="tablist"
              aria-orientation="vertical"
              aria-label={typeof label === "string" ? label : t("stages")}
              onKeyDown={(event) => onKeyDown(event, group)}
              className="flex flex-col gap-0.5"
            >
              {places.map((place, at) => {
                const chosen = isChosen(place, group, view, stage, block)
                const tone: Tone = place.kind === "all" ? "neutral" : place.stage.tone
                const Icon = place.kind === "all" ? LayoutList : (place.stage.icon ?? undefined)
                const count = place.kind === "all" ? group.all : place.stage.count
                const rule = place.kind === "all" ? undefined : words(place.stage.rule)
                const quiet = place.kind === "block" && count === 0 && !chosen
                return (
                  <div key={place.id ?? "\u0000all"} className="contents">
                    {at === firstBlock ? (
                      <p
                        aria-hidden
                        className="mt-2 mb-0.5 px-2.5 text-caption font-medium text-tertiary"
                      >
                        {t("blocksHeading")}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={chosen}
                      tabIndex={chosen || (!chosenHere && place.kind === "all") ? 0 : -1}
                      title={typeof rule === "string" ? rule : undefined}
                      onClick={() => choose(group, place)}
                      className={cx(
                        "flex h-8 w-full min-w-0 items-center gap-2.5 rounded-lg pr-2 pl-2.5 text-left text-body transition-colors duration-fast",
                        chosen
                          ? "bg-raised font-medium text-primary shadow-xs ring-1 ring-default ring-inset dark:bg-hover dark:ring-strong/60"
                          : cx(
                              "hover:bg-hover hover:text-primary",
                              quiet ? "text-tertiary" : "text-secondary",
                            ),
                        // Inside: the column scrolls, and would clip a ring drawn around.
                        focusRingInset,
                      )}
                    >
                      {Icon === undefined ? (
                        <span className="flex size-4 shrink-0 items-center justify-center">
                          <span
                            aria-hidden
                            className={cx("size-2 rounded-full", TONE_DOT_BG[tone])}
                          />
                        </span>
                      ) : (
                        <Icon
                          aria-hidden
                          className={cx(
                            "size-4 shrink-0",
                            place.kind === "all" ? "text-tertiary" : TONE_DOT_TEXT[tone],
                            quiet && "opacity-60",
                          )}
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        {place.kind === "all" ? t("allStages") : words(place.stage.label)}
                      </span>
                      <Count place={place} count={count} />
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
      {after === undefined ? null : <div className="flex flex-col">{after}</div>}
    </nav>
  )
}

/**
 * The column of views in a menu, where the list has no room beside it: a button that says the
 * place shown ("My merge requests · Ready 1") and opens the column; a choice closes it.
 */
export const ViewSwitcher = (props: Omit<ViewNavProps, "activation" | "className">) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  const [open, setOpen] = useState(false)
  const group = props.groups.find((one) => one.view.id === props.view) ?? props.groups[0]
  const shown =
    props.block === null
      ? group?.stages.find((one) => one.id === props.stage)
      : group?.blocks?.find((one) => one.id === props.block)
  const count = shown === undefined ? (group?.all ?? null) : shown.count
  const Icon = shown === undefined ? LayoutList : (shown.icon ?? LayoutList)
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="start"
      aria-label={t("views")}
      // The panel, not the first view's "Notify me": its tooltip would open at once.
      focusPanel
      className="w-72 p-2"
      trigger={
        <button
          type="button"
          aria-haspopup="dialog"
          title={t("chooseView")}
          className={cx(
            "inline-flex h-control-md max-w-full min-w-0 shrink-0 items-center gap-2 rounded-lg px-2.5 text-body font-medium whitespace-nowrap text-primary",
            "ring-1 ring-field-line ring-inset transition-colors duration-fast hover:bg-hover/60",
            focusRing,
            "focus-visible:outline-offset-0 focus-visible:ring-transparent",
          )}
        >
          <Icon
            aria-hidden
            className={cx(
              "size-4 shrink-0",
              shown === undefined ? "text-tertiary" : TONE_DOT_TEXT[shown.tone],
            )}
          />
          <span className="min-w-0 truncate">
            {group === undefined ? null : (
              <span className="text-secondary">{words(group.view.label)} · </span>
            )}
            {shown === undefined ? t("allStages") : words(shown.label)}
          </span>
          {count === null ? null : (
            <span className="text-small text-tertiary tabular-nums">{count}</span>
          )}
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        </button>
      }
    >
      <ViewNav
        {...props}
        activation="manual"
        onSelect={(view, stage) => {
          setOpen(false)
          props.onSelect(view, stage)
        }}
        onSelectBlock={(view, block) => {
          setOpen(false)
          props.onSelectBlock(view, block)
        }}
      />
    </Popover>
  )
}
