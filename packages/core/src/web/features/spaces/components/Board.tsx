import {
  isWaitForMe,
  SPACE_LIMITS,
  type Space,
  type SpaceView,
  type TargetSummary,
  targetKey,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  List,
  Row,
  SearchField,
  SegmentedControl,
  StatusDot,
  Tooltip,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  LaunchOnSelected,
  runMarkOf,
  StateMark,
  useTargetKindIcon,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Layers, SearchX } from "lucide-react"
import { type MouseEvent, type ReactNode, useMemo, useState } from "react"
import { ActionsMenu, NextStepButton } from "../../catalog/index.ts"
import { boardQueryAtom, spaceFormAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import {
  type BoardGroup,
  type BoardRow,
  boardOf,
  EVERYTHING,
  filtersOf,
  kindsIn,
  type LinkedRow,
  leadKindOf,
} from "../model/board.ts"
import type { Place } from "../model/places.ts"
import { STAGE_TONES } from "./looks.ts"
import { PaneBar } from "./Pane.tsx"

const TOGETHER = "together"
const NO_KINDS: ReadonlyArray<never> = []
const NONE_PICKED: ReadonlySet<string> = new Set()

/** A name inside a sentence: "Issues and merge requests". */
const lowerFirst = (name: string) => name.slice(0, 1).toLowerCase() + name.slice(1)

/** Who has a target, as its source names them. */
const Who = ({ target }: { readonly target: TargetSummary }) => {
  const t = useT(SpacesWebMessages)
  return target.who === undefined ? (
    <span className="text-tertiary">{t("nobody")}</span>
  ) : (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Avatar name={target.who} size="sm" labelled={false} />
      <span className="truncate">{target.who}</span>
    </span>
  )
}

/** Its reference, then its title. */
export const TargetWords = ({ target }: { readonly target: TargetSummary }) => (
  <span className="flex min-w-0 items-baseline gap-2">
    <span className="shrink-0 font-mono text-mono-sm text-secondary">{target.label}</span>
    {target.title === "" || target.title === target.label ? null : (
      <span className="min-w-0 truncate">{target.title}</span>
    )}
  </span>
)

/** What the row holds is not the row: a click there stays there. */
const apart = (event: MouseEvent) => event.stopPropagation()

/** One target under a row: a merge request of the issue, whoever wrote it. */
const Linked = ({
  row,
  onOpen,
}: {
  readonly row: LinkedRow
  readonly onOpen: (target: TargetSummary) => void
}) => {
  const t = useT(SpacesWebMessages)
  const Icon = useTargetKindIcon()(row.item.target.ref.kind)
  const { target } = row.item
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps its buttons' clicks from the row's.
    // biome-ignore lint/a11y/useKeyWithClickEvents: the same.
    <div
      onClick={apart}
      className="@container flex min-w-0 items-center gap-2 rounded-md pl-2 text-small hover:bg-hover"
    >
      <button
        type="button"
        aria-label={t("openHere", { label: target.label })}
        onClick={() => onOpen(target)}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 rounded-md py-1.5 text-left text-primary focus-visible:outline-2 focus-visible:outline-focus @md:flex-nowrap"
      >
        <span className="flex min-w-0 basis-full items-center gap-2 @md:basis-auto">
          <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <TargetWords target={target} />
        </span>
        {row.stage === null ? null : (
          <span className="flex shrink-0 items-center gap-1.5 text-secondary">
            <StatusDot tone={STAGE_TONES[row.stage.tone]} size={6} label="" />
            <TextView text={row.stage.label} />
          </span>
        )}
        {row.blocks.map((block) => (
          <Badge key={block.id} tone={STAGE_TONES[block.tone]}>
            <TextView text={block.label} />
          </Badge>
        ))}
        {row.guessed ? (
          <span className="shrink-0 whitespace-nowrap text-tertiary italic">{t("guessed")}</span>
        ) : null}
        <span className="ml-auto flex min-w-0 shrink-0 items-center text-secondary">
          <Who target={target} />
        </span>
      </button>
      <ActionsMenu targets={[target.ref]} />
    </div>
  )
}

/** What works on a row now: its mark, and how many when there are several. */
const Works = ({ row }: { readonly row: BoardRow }) => {
  const t = useT(SpacesWebMessages)
  const first =
    row.runs.find((run) => run.waitingForMe || run.waits.some(isWaitForMe)) ?? row.runs[0]
  if (first === undefined) return null
  return (
    <Tooltip content={t("works", { count: row.runs.length })}>
      <span className="inline-flex items-center gap-1.5">
        <StateMark {...runMarkOf(first)} iconOnly />
        {row.runs.length > 1 ? (
          <span className="text-small text-tertiary tabular-nums">+{row.runs.length - 1}</span>
        ) : null}
      </span>
    </Tooltip>
  )
}

const GroupTitle = ({
  group,
  id,
  count,
  kindName,
}: {
  readonly group: BoardGroup | undefined
  readonly id: string
  readonly count: number
  /** Said when the list holds rows of several kinds. */
  readonly kindName: ReactNode
}) => {
  const t = useT(SpacesWebMessages)
  const stage = group?.stage ?? null
  return (
    <h3 id={id} className="flex items-center gap-2 px-1 text-small font-medium text-secondary">
      <StatusDot tone={stage === null ? "neutral" : STAGE_TONES[stage.tone]} label="" />
      {stage === null ? t("noStage") : <TextView text={stage.label} />}
      {kindName === null ? null : <span className="font-normal text-tertiary">· {kindName}</span>}
      <span className="font-normal text-tertiary tabular-nums">{count}</span>
    </h3>
  )
}

/**
 * Everything a space holds, by the stage it is at: each thing it follows, with what is linked to
 * it under it, who has it, what works on it, its next step and its menu of actions. Several picked
 * launch at once. A row opens beside.
 */
export const Board = ({
  space,
  view,
  onOpen,
  actions,
}: {
  readonly space: Space
  readonly view: SpaceView
  readonly onOpen: (place: Place) => void
  readonly actions: ReactNode
}) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const f = useFormatters()
  const catalog = useAtomValue(catalogValueAtom)
  const iconOf = useTargetKindIcon()
  const [query, setQuery] = useAtom(boardQueryAtom(space.id))
  const openForm = useAtomSet(spaceFormAtom)
  const [picked, setPicked] = useState<ReadonlySet<string>>(NONE_PICKED)
  const lead = leadKindOf(space.follows)
  const read = catalog?.targetKinds
  // What the space is about first: its words name what the kinds share.
  const kinds = useMemo(
    () => (read ?? NO_KINDS).toSorted((a, b) => Number(b.kind === lead) - Number(a.kind === lead)),
    [read, lead],
  )
  const groups = useMemo(
    () => boardOf({ targets: view.targets, runs: view.runs, lead }, kinds, query),
    [view.targets, view.runs, lead, kinds, query],
  )
  const present = useMemo(() => kindsIn(view.targets), [view.targets])
  const listed = useMemo(
    () =>
      query.kind === null
        ? view.targets
        : view.targets.filter((item) => item.target.ref.kind === query.kind),
    [view.targets, query.kind],
  )
  const filters = useMemo(() => filtersOf(listed, kinds), [listed, kinds])
  const rows = useMemo(
    () => groups.flatMap((group) => group.rows.map((row) => ({ row, group }))),
    [groups],
  )
  const plural = (kind: string) => {
    const info = kinds.find((one) => one.kind === kind)
    return info === undefined ? kind : text(info.plural)
  }
  const title =
    present.length === 0
      ? t("everything")
      : f.list(present.map((kind, at) => (at === 0 ? plural(kind) : lowerFirst(plural(kind)))))
  const open = (target: TargetSummary) => onOpen({ _tag: "Target", target: target.ref })
  const chosen = rows.flatMap(({ row }) => (picked.has(row.key) ? [row.item.target.ref] : []))
  // One launch is about one kind of thing.
  const [first] = chosen
  const launched = chosen.filter((ref) => ref.kind === first?.kind)

  return (
    <section aria-label={title} className="flex h-full min-w-0 flex-col">
      <PaneBar
        icon={<Layers aria-hidden className="size-4 shrink-0 text-tertiary" />}
        title={<h2 className="truncate text-body font-semibold text-primary">{title}</h2>}
      >
        {actions}
      </PaneBar>
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <SearchField
          size="sm"
          pageSearch
          value={query.text}
          onChange={(next) => setQuery((now) => ({ ...now, text: next }))}
          placeholder={t("search")}
          className="min-w-40 flex-1"
        />
        {filters.length < 2 ? null : (
          <SegmentedControl
            size="sm"
            aria-label={t("filters")}
            value={filters.some((one) => one.id === query.filter) ? query.filter : "all"}
            onChange={(filter) => setQuery((now) => ({ ...now, filter }))}
            options={filters.slice(0, 5).map((one) => ({
              value: one.id,
              count: one.count,
              label:
                one.label !== null
                  ? text(one.label)
                  : t(one.id === "all" ? "filter.all" : "filter.nobody"),
            }))}
          />
        )}
        {present.length < 2 ? null : (
          <SegmentedControl
            size="sm"
            aria-label={t("kinds")}
            value={query.kind ?? TOGETHER}
            onChange={(kind) =>
              setQuery((now) => ({ ...now, filter: "all", kind: kind === TOGETHER ? null : kind }))
            }
            options={[
              { value: TOGETHER, label: t("together"), icon: Layers, iconOnly: true },
              ...present.slice(0, 4).map((kind) => ({
                value: kind,
                label: plural(kind),
                icon: iconOf(kind) as typeof Layers,
                iconOnly: true,
                hint: plural(kind),
              })),
            ]}
          />
        )}
        {launched.length === 0 ? null : (
          <span className="flex items-center gap-2 text-small text-secondary">
            {t("picked", { count: picked.size })}
            <LaunchOnSelected targets={launched} />
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {view.targets.length === 0 ? (
          <EmptyState
            icon={Layers}
            title={t("boardEmpty")}
            description={t("boardEmptyHelp")}
            primary={
              <Button variant="primary" onClick={() => openForm({ id: space.id })}>
                {t("edit")}
              </Button>
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title={t("boardNoMatch")}
            description={t("boardNoMatchHelp")}
            primary={<Button onClick={() => setQuery(EVERYTHING)}>{t("showAll")}</Button>}
          />
        ) : (
          <List
            aria-label={title}
            items={rows}
            getKey={({ row }) => row.key}
            grouped={({ group }) => group.id}
            groupLabel={(group, count, id) => {
              const found = groups.find((one) => one.id === group)
              return (
                <GroupTitle
                  group={found}
                  id={id}
                  count={count}
                  kindName={
                    found === undefined || new Set(groups.map((one) => one.kind)).size < 2
                      ? null
                      : plural(found.kind)
                  }
                />
              )
            }}
            selection={{ selected: picked, onChange: setPicked }}
            selectLabel={({ row }) => t("pick", { label: row.item.target.label })}
            onOpen={({ row }) => open(row.item.target)}
            renderRow={({ row }, state) => {
              const { target } = row.item
              const Icon = iconOf(target.ref.kind)
              return (
                <div className="flex flex-col">
                  <Row
                    selected={state.selected}
                    leading={<Icon aria-hidden className="size-4 text-tertiary" />}
                    title={<TargetWords target={target} />}
                    titleHint={target.title}
                    badges={
                      row.blocks.length === 0
                        ? undefined
                        : row.blocks.map((block) => (
                            <Badge key={block.id} tone={STAGE_TONES[block.tone]}>
                              <TextView text={block.label} />
                            </Badge>
                          ))
                    }
                    meta={<Who target={target} />}
                    trailing={<Works row={row} />}
                    controls={
                      <>
                        <NextStepButton target={target.ref} />
                        <ActionsMenu targets={[target.ref]} />
                      </>
                    }
                    chevron={false}
                    onClick={() => open(target)}
                  />
                  {row.linked.length === 0 ? null : (
                    <ul
                      aria-label={t("linked", { label: target.label })}
                      className="relative z-[1] -mt-1.5 mr-2 mb-2 ml-9 flex min-w-0 flex-col border-l border-subtle pl-1.5"
                    >
                      {row.linked.map((one) => (
                        <li key={one.key} className="min-w-0">
                          <Linked row={one} onOpen={open} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            }}
          />
        )}
        {view.total > view.targets.length ? (
          <p className="pt-3 text-small text-tertiary">
            {t("more", { shown: SPACE_LIMITS.targets, total: view.total })}
          </p>
        ) : null}
      </div>
    </section>
  )
}

/** The target `key` of the space, `undefined` once it left it. */
export const targetOf = (view: SpaceView, key: string) =>
  view.targets.find((item) => targetKey(item.target.ref) === key)
