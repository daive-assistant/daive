import { useAtomValue } from "@effect/atom-react"
import { Pencil, Play, Plus, X } from "lucide-react"
import { type ReactNode, useState } from "react"
import {
  pageField,
  type TargetRef,
  type TargetSnapshot,
  targetKey,
  type ViewPage,
} from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import {
  AsyncContent,
  Button,
  TargetListFrameView as Frame,
  IconButton,
  List,
  ListSkeleton,
  type Loadable,
  type Selection,
  type ShownCapNoteProps,
} from "../ui/index.ts"
import { CustomFilters } from "./CustomFilters.tsx"
import { targetKindAtom } from "./catalog.ts"
import { ActivityBadge, useLaunch } from "./host.tsx"
import { SdkWebMessages } from "./messages.ts"
import { useTargetLooks } from "./slots.tsx"
import { type FilterMatch, frameModel } from "./targetList.ts"
import { PagePart } from "./usePageContext.tsx"

/** What the frame gives each row to place: the activity badge, after the title. */
export interface FrameRowSlots {
  readonly activity: ReactNode
}

export interface TargetListFrameProps {
  /**
   * `tabs` (the default): the views as rows of stage tabs above the list. `sidebar`: the views in
   * a column at the left (a menu where there is no room), each with its stages and its blocks as
   * places; above the list, the text filter and the plugin's controls only.
   */
  readonly layout?: "tabs" | "sidebar" | undefined
  /** The kind of target the views list, e.g. `forge.merge_request`. */
  readonly kind: string
  /** The `ViewPage` of each view of the kind, in the plugin's order of the rows. */
  readonly pages: Loadable<ReadonlyArray<ViewPage>>
  readonly view: string
  /** `null`: every stage. */
  readonly stage: string | null
  /** One click to any tab of any view. */
  readonly onSelect: (view: string, stage: string | null) => void
  /** The block that narrows the stage (a stage the kind declares as a block), `null` for none. */
  readonly block?: string | null | undefined
  readonly onBlock?: ((block: string | null) => void) | undefined
  /** The text filter, when the page keeps it (in its URL); the frame keeps its own otherwise. */
  readonly filter?: string | undefined
  readonly onFilter?: ((filter: string) => void) | undefined
  /** Whether a row passes the text filter, when the plugin reads more than reference and title. */
  readonly matches?: FilterMatch | undefined
  /** What the text filter reads, when the plugin's rule reads more ("..., branch, author"). */
  readonly filterPlaceholder?: string | undefined
  /** The plugin's own controls (project, reviewer…), after the text filter. */
  readonly filters?: ReactNode
  /** Whether a row passes the plugin's controls; with `narrowed`, whether they narrow now. */
  readonly keep?: ((target: TargetSnapshot) => boolean) | undefined
  readonly narrowed?: boolean | undefined
  /** After the blocks: a toggle ("Without drafts"), a reset. */
  readonly extras?: ReactNode
  /** At the right of the rule's line. */
  readonly sort?: ReactNode
  /** Clears every filter, offered when they hide every row. */
  readonly onClearFilters?: (() => void) | undefined
  /** Where the source shows everything: "See on the forge". */
  readonly more?: ShownCapNoteProps["more"]
  /**
   * The most rows the plugin reads of a view whose source gives no total: a view that reaches it
   * says "at least 500", never a silent cut.
   */
  readonly cap?: number | undefined
  /** "Add a view", after the views: opens the plugin's picker. */
  readonly onAddView?: (() => void) | undefined
  /** "Remove" on each view the person added (`custom`). */
  readonly onRemoveView?: ((view: string) => void) | undefined
  /** "Edit" on each view the person added (`custom`), in the views' column. */
  readonly onEditView?: ((view: string) => void) | undefined
  /**
   * "Advanced filters", after the plugin's controls: the filters the person made on the kind
   * (`TargetKindInfo.filters`), one applied to whichever view shows. Given, the frame offers it;
   * "New filter" calls it to open the plugin's editor.
   */
  readonly onAddFilter?: (() => void) | undefined
  /** "Edit" beside each filter of "Advanced filters". */
  readonly onEditFilter?: ((filter: string) => void) | undefined
  /** The filter applied, `null` for none: the page keeps it (in its URL). */
  readonly customFilter?: string | null | undefined
  readonly onCustomFilter?: ((filter: string | null) => void) | undefined
  /** A row, usually a components `Row`; the frame gives it the activity badge to place. */
  readonly renderRow: (target: TargetSnapshot, slots: FrameRowSlots) => ReactNode
  /**
   * The rows the person selected, by `targetKey`: a checkbox on each row, `x`, `Shift+x`,
   * `Mod+A`, `Esc`. The plugin keeps it and draws what else to do with them (a bar under the
   * frame); the frame offers `Launch on 12…`, the launch dialog on the selected rows as a batch
   * (one run per target). Left out, the rows have no checkbox.
   */
  readonly selection?: Selection | undefined
  /** The checkbox's accessible name for a row ("Select T-12"). */
  readonly selectLabel?: ((target: TargetSnapshot) => string) | undefined
}

/**
 * `Launch on 12`: the launch dialog on the rows I selected, in their order, as a batch (one run per
 * target) once there are two or more. Nothing while none is selected. The host's frame draws it;
 * a page that draws `TargetListFrameView` itself gives it as the frame's `extras`.
 */
export const LaunchOnSelected = ({ targets }: { readonly targets: ReadonlyArray<TargetRef> }) => {
  const t = useT(SdkWebMessages)
  const launch = useLaunch()
  if (targets.length === 0) return null
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={Play}
      onClick={() => launch({ targets, ...(targets.length > 1 ? { batch: true } : {}) })}
    >
      {t("launchOn", { n: targets.length })}
    </Button>
  )
}

/**
 * The frame of a list of targets of one kind, offered as views by a plugin. The frame owns, the
 * same for every plugin: the views as rows of stage tabs with their icons, tones and counts (from
 * the kind and its `TargetLook.stages`), the blocks as red filters, the text filter, the stage's
 * rule and how many the filters leave, the activity badge of each row (from runs), the shown cap
 * ("500 of 812 shown", never a silent cut), the empty sentence of each stage. The plugin gives
 * the rows, its own controls and a row's body; it never draws a tab, a count or an activity badge.
 */
export const TargetListFrame = ({
  layout = "tabs",
  kind,
  pages,
  view,
  stage,
  onSelect,
  block = null,
  onBlock,
  filter,
  onFilter,
  matches,
  filterPlaceholder,
  filters,
  keep,
  narrowed,
  extras,
  sort,
  onClearFilters,
  more,
  cap,
  onAddView,
  onRemoveView,
  onEditView,
  onAddFilter,
  onEditFilter,
  customFilter = null,
  onCustomFilter,
  renderRow,
  selection,
  selectLabel,
}: TargetListFrameProps) => {
  const t = useT(SdkWebMessages)
  const words = useText()
  const info = useAtomValue(targetKindAtom(kind))
  const looks = useTargetLooks().get(kind)?.value.stages
  const [ownFilter, setOwnFilter] = useState("")
  const text = filter ?? ownFilter
  const setText = onFilter ?? setOwnFilter
  return (
    <AsyncContent state={pages} skeleton={<ListSkeleton />} errorTitle={t("readFailed")}>
      {(all) => {
        const model = frameModel({
          kind: info,
          looks,
          pages: all,
          view,
          stage,
          block,
          filter: text,
          matches,
          keep,
          narrowed,
          blocksIn: layout === "sidebar" ? "view" : "stage",
          customFilter,
        })
        const advanced =
          onAddFilter === undefined ? null : (
            <CustomFilters
              filters={info?.filters ?? []}
              value={model.customFilter}
              onChange={(next) => onCustomFilter?.(next)}
              onAdd={onAddFilter}
              onEdit={onEditFilter}
            />
          )
        const current = model.view ?? view
        const selectedKeys = selection?.selected ?? new Set<string>()
        // What is selected among the rows shown, in their order: what a batch launches on.
        const chosen = model.rows.filter((target) => selectedKeys.has(targetKey(target.ref)))
        const launchOn =
          chosen.length === 0 ? null : (
            <LaunchOnSelected targets={chosen.map((target) => target.ref)} />
          )
        return (
          <>
            {/* In the page context: what the list shows, the same for every plugin. */}
            <PagePart
              part={{
                owner: "core",
                kind: "targetList",
                fields: {
                  targetKind: pageField.technical(kind),
                  view: pageField.technical(current),
                  stage: pageField.technical(model.stage),
                  block: pageField.technical(model.block),
                  customFilter: pageField.technical(model.customFilter),
                  filter: pageField.written(text),
                  narrowed: pageField.technical(narrowed ?? false),
                  rows: pageField.technical(model.rows.length),
                  loaded: pageField.technical(model.loaded),
                  total: pageField.technical(model.total),
                  visible: pageField.reference(model.rows.map((target) => target.label)),
                  selected: pageField.reference(
                    model.rows
                      .filter((target) => selectedKeys.has(targetKey(target.ref)))
                      .map((target) => target.label),
                  ),
                },
              }}
            />
            <Frame
              layout={layout}
              groups={model.groups.map((group) => {
                const declared = info?.views.find((one) => one.id === group.id)
                const named = words(group.label)
                const custom = declared?.custom === true
                return {
                  view: { id: group.id, label: group.label },
                  all: group.all,
                  stages: group.stages,
                  blocks: group.blocks,
                  controls: !custom ? undefined : layout === "sidebar" ? (
                    // The column's: small icons, their names in their tooltips.
                    <>
                      {onEditView === undefined ? null : (
                        <IconButton
                          size="xs"
                          icon={Pencil}
                          label={t("editView", { view: named })}
                          onClick={() => onEditView(group.id)}
                          className="text-tertiary hover:text-primary"
                        />
                      )}
                      {onRemoveView === undefined ? null : (
                        <IconButton
                          size="xs"
                          icon={X}
                          label={t("removeView", { view: named })}
                          onClick={() => onRemoveView(group.id)}
                          className="text-tertiary hover:text-primary"
                        />
                      )}
                    </>
                  ) : onRemoveView === undefined ? undefined : (
                    <IconButton
                      size="sm"
                      variant="ghost"
                      icon={X}
                      label={t("removeView", { view: named })}
                      onClick={() => onRemoveView(group.id)}
                    />
                  ),
                }
              })}
              afterViews={
                onAddView === undefined ? undefined : layout === "sidebar" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Plus}
                    onClick={onAddView}
                    className="justify-start self-stretch px-2.5 text-secondary"
                  >
                    {t("addView")}
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" icon={Plus} onClick={onAddView}>
                    {t("addView")}
                  </Button>
                )
              }
              view={current}
              stage={model.stage}
              onSelect={onSelect}
              blocks={model.blocks}
              block={model.block}
              onBlock={onBlock}
              rule={model.rule ?? undefined}
              empty={model.empty ?? undefined}
              filter={text}
              onFilterChange={setText}
              filterPlaceholder={filterPlaceholder ?? t("filterPlaceholder")}
              loaded={model.loaded}
              total={model.total}
              cap={cap}
              matching={model.matching}
              more={more}
              toolbar={
                advanced === null ? (
                  filters
                ) : (
                  <>
                    {filters}
                    {advanced}
                  </>
                )
              }
              extras={
                launchOn === null ? (
                  extras
                ) : (
                  <>
                    {extras}
                    {launchOn}
                  </>
                )
              }
              sort={sort}
              onClearFilters={() => {
                setText("")
                // In the views' column a block is a place, not a filter: it stays.
                if (layout !== "sidebar") onBlock?.(null)
                if (model.customFilter !== null) onCustomFilter?.(null)
                onClearFilters?.()
              }}
            >
              <List
                aria-label={t("targets")}
                items={model.rows}
                getKey={(target) => targetKey(target.ref)}
                selection={selection}
                selectLabel={selectLabel ?? ((target) => t("selectRow", { target: target.label }))}
                renderRow={(target) =>
                  renderRow(target, { activity: <ActivityBadge target={target.ref} /> })
                }
              />
            </Frame>
          </>
        )
      }}
    </AsyncContent>
  )
}
