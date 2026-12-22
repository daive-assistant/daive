import {
  Check,
  Folder,
  FolderGit2,
  ListFilter,
  Puzzle,
  SlidersHorizontal,
  Target,
  TriangleExclamationPoint,
} from "lucide-react"
import type { ReactNode } from "react"
import {
  type Binding,
  bindingOfKind,
  bindingsWithFilter,
  bindingsWithKind,
  bindingsWithoutKind,
  bindingsWithSource,
  bindingsWithStage,
  bindingsWithView,
  type InputSpec,
  offeredKinds,
  sourceFieldsFor,
  sourceKey,
  sourceOfKey,
  strayFilters,
  strayInputs,
  strayStages,
  strayViews,
  type TargetKindInfo,
  targetFills,
  WORKSPACE_KIND,
  WORKTREE_KIND,
  workspaceSourceFieldsFor,
} from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import { Banner, Button, Switch } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import type { IconComponent } from "./plugin.ts"
import { useTargetLooks } from "./slots.tsx"
import { type FrameTone, TONE_OF_LOOK, TONE_OF_STAGE } from "./targetList.ts"

/** A kind's name in a sentence: "Merge request" becomes "merge request". */
const lowerFirst = (text: string) =>
  /^[A-Z][a-z]/.test(text) ? `${text.charAt(0).toLowerCase()}${text.slice(1)}` : text

/**
 * A kind no active plugin describes, in words: its last segment, `_` as spaces, capital first
 * (`forge.merge_request` gives "Merge request").
 */
const kindWords = (kind: string): string => {
  const words = (kind.split(".").at(-1) ?? kind).replaceAll("_", " ")
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** The icon of a kind of target: its plugin's look, a folder for a workspace, a worktree's. */
export const useTargetKindIcon = (): ((kind: string) => IconComponent) => {
  const targetLooks = useTargetLooks()
  return (kind) =>
    kind === WORKSPACE_KIND
      ? Folder
      : kind === WORKTREE_KIND
        ? FolderGit2
        : (targetLooks.get(kind)?.value.icon ?? Target)
}

/** A native `<select>` in a table: 32 px, the field's line. */
const SELECT =
  "h-8 w-full min-w-0 appearance-none rounded-lg border border-field-line bg-field pr-7 pl-2.5 text-small text-primary transition-colors duration-fast hover:border-strong focus-visible:border-focus focus-visible:ring-4 focus-visible:ring-focus/15 focus-visible:outline-hidden"

export interface BindingsEditorProps {
  readonly bindings: ReadonlyArray<Binding>
  /** The inputs of what is launched: a row of the table each. */
  readonly inputs: ReadonlyArray<InputSpec>
  /** The kinds of target of the catalog. */
  readonly kinds: ReadonlyArray<TargetKindInfo>
  readonly onChange: (bindings: ReadonlyArray<Binding>) => void
  /** The line under a kind's name, given the kind in a sentence ("merge request"). */
  readonly sentence: (kind: string) => string
  /** Said while no kind is on and the catalog offers none; nothing without one. */
  readonly none?: string | undefined
  /** How an input's name shows in the table (`{{ name }}`, as an agent's prompt writes it). */
  readonly inputChip?: ((name: string) => ReactNode) | undefined
  /** Said in a card when there is no input to fill. */
  readonly noInputs?: string | undefined
}

/** An input's name, in mono, violet: the default of `inputChip`. */
const InputName = ({ name }: { readonly name: string }) => (
  <span className="inline-flex rounded-md bg-tint-violet px-1.5 py-px font-mono text-[12px] text-tint-violet-fg ring-1 ring-tint-violet-line ring-inset">
    {name}
  </span>
)

/** The table of a kind that is on: each input, and where its value comes from at launch. */
const MappingTable = ({
  kind,
  props,
}: {
  readonly kind: TargetKindInfo
  readonly props: BindingsEditorProps
}) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const { bindings, inputs, onChange } = props
  const binding = bindingOfKind(bindings, kind.kind)
  const kindLabel = text(kind.label)
  if (binding === undefined) return null
  const strays = strayInputs(binding, inputs)
  const chip = props.inputChip ?? ((name: string) => <InputName name={name} />)
  // Whether a row says who wrote its value: then every row keeps room for that pill.
  const pills = inputs.some((input) => {
    const source = binding.inputs?.[input.name]
    if (source?.from !== "target" || source.field === undefined) return false
    const trust = kind.fields.find((one) => one.name === source.field)?.trust
    return trust === "outside" || trust === "team"
  })
  return (
    <div className="border-t border-working-line/60 bg-raised px-4 py-3">
      {inputs.length === 0 ? (
        <p className="text-small text-secondary">{props.noInputs ?? t("bindings.noInputs")}</p>
      ) : (
        <table className="w-full table-fixed text-body">
          <thead>
            <tr className="text-left text-small text-secondary">
              <th scope="col" className="w-2/5 pb-2 font-medium">
                {t("bindings.input")}
              </th>
              <th scope="col" className="pb-2 font-medium">
                {t("bindings.value")}
              </th>
            </tr>
          </thead>
          <tbody>
            {inputs.map((input) => {
              const source = binding.inputs?.[input.name]
              const key = sourceKey(source)
              const fields = sourceFieldsFor(kind, input)
              const workspace = workspaceSourceFieldsFor(input)
              const field =
                source?.from === "target" && source.field !== undefined
                  ? kind.fields.find((one) => one.name === source.field)
                  : undefined
              const unknown =
                source?.from === "target" && source.field !== undefined && field === undefined
              const offered =
                key === "" ||
                key === "target" ||
                fields.some((one) => `target:${one.name}` === key) ||
                workspace.some((one) => `workspace:${one.name}` === key)
              return (
                <tr key={input.name}>
                  <td className="truncate py-1 pr-3 align-middle">{chip(input.name)}</td>
                  <td className="py-1">
                    <div className="flex items-center gap-2">
                      <div className="relative min-w-0 flex-1">
                        <select
                          value={key}
                          aria-label={t("bindings.valueOf", {
                            input: input.name,
                            kind: kindLabel,
                          })}
                          onChange={(event) =>
                            onChange(
                              bindingsWithSource(
                                bindings,
                                kind.kind,
                                input.name,
                                sourceOfKey(event.target.value, source),
                              ),
                            )
                          }
                          title={
                            field === undefined ? undefined : `${text(field.label)} · ${field.name}`
                          }
                          className={`${SELECT} ${unknown ? "border-danger-line text-danger" : ""}`}
                        >
                          <option value="">{t("bindings.typed")}</option>
                          {targetFills(kind.kind, input) ? (
                            <option value="target">{t("bindings.itself")}</option>
                          ) : null}
                          {fields.length === 0 ? null : (
                            <optgroup label={t("bindings.fromTarget", { kind: kindLabel })}>
                              {fields.map((one) => (
                                <option
                                  key={one.name}
                                  value={`target:${one.name}`}
                                  title={one.name}
                                >
                                  {text(one.label)}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {kind.kind === WORKSPACE_KIND || workspace.length === 0 ? null : (
                            <optgroup label={t("bindings.fromWorkspace")}>
                              {workspace.map((one) => (
                                <option
                                  key={one.name}
                                  value={`workspace:${one.name}`}
                                  title={one.name}
                                >
                                  {text(one.label)}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {offered ? null : (
                            <option value={key}>
                              {unknown && source?.from === "target"
                                ? t("bindings.unknownField", { field: source.field ?? "" })
                                : key}
                            </option>
                          )}
                        </select>
                        <span
                          aria-hidden
                          className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[10px] text-tertiary"
                        >
                          ▾
                        </span>
                      </div>
                      {/* A column of its own, the same width on every row: the selects line up. */}
                      {pills ? (
                        <span className="flex w-36 shrink-0 justify-start">
                          {/* One wording, as the launch and the run say it: a team's text is
                              fenced as an outsider's; who wrote it is in the tooltip. */}
                          {field?.trust === "outside" || field?.trust === "team" ? (
                            <span
                              title={field.trust === "team" ? t("bindings.team") : undefined}
                              className="truncate rounded-md bg-waiting-soft px-1.5 py-px text-[11px] text-waiting ring-1 ring-waiting-line ring-inset"
                            >
                              {t("bindings.untrusted")}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {strays.map((name) => (
        <div key={name} className="mt-2 flex items-center gap-2 text-small text-danger">
          <TriangleExclamationPoint aria-hidden className="size-3.5 shrink-0" />
          <span className="flex-1">{t("bindings.stray", { name })}</span>
          <button
            type="button"
            onClick={() => onChange(bindingsWithSource(bindings, kind.kind, name, null))}
            className="font-medium underline underline-offset-2"
          >
            {t("bindings.remove")}
          </button>
        </div>
      ))}
    </div>
  )
}

/**
 * Where a launchable launches from: a card per kind of target of the catalog, its switch, and
 * once on, the table "Input | Its value at launch" that says which field of the target fills each
 * input. A kind no active plugin brings shows apart, to remove. Every action editor uses it.
 */
export const BindingsEditor = (props: BindingsEditorProps) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const iconOf = useTargetKindIcon()
  const { bindings, inputs, onChange } = props
  const offered = offeredKinds(props.kinds, bindings)
  const missing = bindings.filter(
    (binding) => !props.kinds.some((one) => one.kind === binding.kind),
  )
  return (
    <div className="flex flex-col gap-3">
      {/* The cards say it with their switches; the sentence only when there is no card. */}
      {bindings.length === 0 && offered.length === 0 && props.none !== undefined ? (
        <p className="rounded-xl border border-dashed border-strong px-4 py-3 text-body text-secondary">
          {props.none}
        </p>
      ) : null}
      {offered.map((kind) => {
        const on = bindingOfKind(bindings, kind.kind) !== undefined
        const Icon = iconOf(kind.kind)
        const label = text(kind.label)
        return (
          <div
            key={kind.kind}
            data-testid={`target-kind-${kind.kind}`}
            className={
              on
                ? "overflow-hidden rounded-xl border border-working-line bg-selected/40 transition-colors"
                : "overflow-hidden rounded-xl border border-default transition-colors"
            }
          >
            <div className="flex items-start gap-3 px-4 py-3.5">
              <Icon
                className={
                  on ? "mt-0.5 size-4 shrink-0 text-accent" : "mt-0.5 size-4 shrink-0 text-tertiary"
                }
              />
              <div className="min-w-0 flex-1">
                <p className="text-body font-medium text-primary">{label}</p>
                <p className="mt-0.5 text-small text-secondary">
                  {props.sentence(lowerFirst(label))}
                </p>
              </div>
              <Switch
                checked={on}
                onChange={(next) => onChange(bindingsWithKind(bindings, inputs, kind, next))}
                label={t("bindings.launchFrom", { kind: label })}
                labelHidden
              />
            </div>
            {on ? <MappingTable kind={kind} props={props} /> : null}
          </div>
        )
      })}
      {missing.map((binding) => (
        <div
          key={binding.kind}
          className="flex items-start gap-3 rounded-xl border border-dashed border-strong px-4 py-3.5 opacity-80"
        >
          <Puzzle aria-hidden className="mt-0.5 size-4 shrink-0 text-tertiary" />
          <div className="min-w-0 flex-1">
            <p className="text-body font-medium text-secondary">{kindWords(binding.kind)}</p>
            <p className="mt-0.5 text-small text-waiting">
              {t("bindings.needs", { plugin: binding.kind.split(".")[0] ?? binding.kind })}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onChange(bindingsWithoutKind(bindings, binding.kind))}
          >
            {t("bindings.remove")}
          </Button>
        </div>
      ))}
    </div>
  )
}

const STAGE_DOT = {
  ok: "bg-success-dot",
  warn: "bg-waiting-dot",
  danger: "bg-danger-dot",
  neutral: "bg-neutral-dot",
} as const

/** A stage's icon in the tone its plugin gives it (`TargetLook.stages`), as the list's tabs. */
const STAGE_ICON: Readonly<Record<FrameTone, string>> = {
  success: "text-success-dot",
  waiting: "text-waiting-dot",
  danger: "text-danger-dot",
  neutral: "text-neutral-dot",
  info: "text-info-dot",
  working: "text-working-dot",
}

export interface RecommendedStagesProps {
  readonly bindings: ReadonlyArray<Binding>
  readonly kinds: ReadonlyArray<TargetKindInfo>
  readonly onChange: (bindings: ReadonlyArray<Binding>) => void
}

/** A chip that toggles, on and off. */
export const CHIP_ON =
  "inline-flex items-center gap-1.5 rounded-lg bg-selected px-2.5 py-1 text-small font-medium text-accent ring-1 ring-focus/60 transition-colors focus-visible:outline-2 focus-visible:outline-focus"
export const CHIP_OFF =
  "inline-flex items-center gap-1.5 rounded-lg bg-field px-2.5 py-1 text-small text-primary ring-1 ring-default transition-colors hover:bg-field-hover focus-visible:outline-2 focus-visible:outline-focus"

/**
 * "Recommended on": per kind it plugs onto that has stages, views or filters, a chip per stage (its
 * rule as its title), a chip per view, the person's own included, and a chip per filter the person
 * made; a stage on makes it the one-click next step of the targets at that stage, a view on of the
 * targets in that view, a filter on of the targets that pass it, whichever view shows them. A stage
 * its plugin no longer declares shows in red, to remove; so does a view or a filter no longer there.
 */
export const RecommendedStages = ({ bindings, kinds, onChange }: RecommendedStagesProps) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const iconOf = useTargetKindIcon()
  const targetLooks = useTargetLooks()
  const staged = bindings.flatMap((binding) => {
    const info = kinds.find((one) => one.kind === binding.kind)
    return info === undefined ||
      (info.stages.length === 0 && info.views.length === 0 && info.filters === undefined)
      ? []
      : [{ binding, info }]
  })
  const strays = strayStages(bindings, kinds)
  const goneViews = strayViews(bindings, kinds)
  const goneFilters = strayFilters(bindings, kinds)
  if (
    staged.length === 0 &&
    strays.length === 0 &&
    goneViews.length === 0 &&
    goneFilters.length === 0
  )
    return null
  return (
    <div className="flex flex-col gap-3">
      {staged.map(({ binding, info }) => {
        const Icon = iconOf(info.kind)
        const chosen = binding.recommendAt ?? []
        const order = info.stages.map((one) => one.id)
        const inViews = binding.recommendIn ?? []
        const viewOrder = info.views.map((one) => one.id)
        const withFilters = binding.recommendWhen ?? []
        const filters = info.filters ?? []
        const filterOrder = filters.map((one) => one.id)
        const looks = targetLooks.get(info.kind)?.value.stages ?? {}
        return (
          <div
            key={info.kind}
            data-testid={`recommend-${info.kind}`}
            className="rounded-xl border border-default px-4 py-3"
          >
            <p className="flex items-center gap-2 text-body font-medium text-primary">
              <Icon className="size-4 shrink-0 text-accent" />
              {t("bindings.recommendLead", { plural: lowerFirst(text(info.plural)) })}
            </p>
            {info.stages.length === 0 ? null : (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {info.views.length === 0 && info.filters === undefined ? null : (
                  <span className="mr-1 text-small text-secondary">{t("bindings.atStages")}</span>
                )}
                {info.stages.map((stage) => {
                  const on = chosen.includes(stage.id)
                  const look = looks[stage.id]
                  const StageIcon = look?.icon
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      aria-pressed={on}
                      title={text(stage.rule)}
                      onClick={() =>
                        onChange(bindingsWithStage(bindings, info.kind, stage.id, order))
                      }
                      className={on ? CHIP_ON : CHIP_OFF}
                    >
                      {on ? (
                        <Check aria-hidden className="size-3.5" />
                      ) : StageIcon !== undefined ? (
                        <StageIcon
                          className={`size-3.5 shrink-0 ${STAGE_ICON[look?.tone === undefined ? TONE_OF_STAGE[stage.tone] : TONE_OF_LOOK[look.tone]]}`}
                        />
                      ) : (
                        <span
                          aria-hidden
                          className={`size-1.5 rounded-full ${STAGE_DOT[stage.tone]}`}
                        />
                      )}
                      {text(stage.label)}
                    </button>
                  )
                })}
              </div>
            )}
            {info.views.length === 0 ? null : (
              <div
                className="mt-2.5 flex flex-wrap items-center gap-1.5"
                data-testid={`recommend-views-${info.kind}`}
              >
                <span className="mr-1 text-small text-secondary">{t("bindings.inViews")}</span>
                {info.views.map((view) => {
                  const on = inViews.includes(view.id)
                  return (
                    <button
                      key={view.id}
                      type="button"
                      aria-pressed={on}
                      title={view.custom === true ? t("bindings.customView") : undefined}
                      onClick={() =>
                        onChange(bindingsWithView(bindings, info.kind, view.id, viewOrder))
                      }
                      className={on ? CHIP_ON : CHIP_OFF}
                    >
                      {on ? (
                        <Check aria-hidden className="size-3.5" />
                      ) : view.custom === true ? (
                        <ListFilter aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                      ) : null}
                      {text(view.label)}
                    </button>
                  )
                })}
              </div>
            )}
            {info.filters === undefined ? null : (
              <div
                className="mt-2.5 flex flex-wrap items-center gap-1.5"
                data-testid={`recommend-filters-${info.kind}`}
              >
                <span className="mr-1 text-small text-secondary">{t("bindings.withFilters")}</span>
                {filters.length === 0 ? (
                  <span className="text-small text-tertiary">{t("bindings.noFilter")}</span>
                ) : (
                  filters.map((filter) => {
                    const on = withFilters.includes(filter.id)
                    return (
                      <button
                        key={filter.id}
                        type="button"
                        aria-pressed={on}
                        title={t("bindings.filterHint")}
                        onClick={() =>
                          onChange(bindingsWithFilter(bindings, info.kind, filter.id, filterOrder))
                        }
                        className={on ? CHIP_ON : CHIP_OFF}
                      >
                        {on ? (
                          <Check aria-hidden className="size-3.5" />
                        ) : (
                          <SlidersHorizontal
                            aria-hidden
                            className="size-3.5 shrink-0 text-tertiary"
                          />
                        )}
                        {text(filter.label)}
                      </button>
                    )
                  })
                )}
              </div>
            )}
          </div>
        )
      })}
      {strays.map(({ kind, stage }) => (
        <Banner
          key={`${kind}:${stage}`}
          tone="danger"
          icon={TriangleExclamationPoint}
          actions={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange(bindingsWithStage(bindings, kind, stage))}
            >
              {t("bindings.remove")}
            </Button>
          }
        >
          {t("bindings.stageUnknown", { stage })}
        </Banner>
      ))}
      {goneViews.map(({ kind, view }) => (
        <Banner
          key={`${kind}/${view}`}
          tone="danger"
          icon={TriangleExclamationPoint}
          actions={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange(bindingsWithView(bindings, kind, view))}
            >
              {t("bindings.remove")}
            </Button>
          }
        >
          {t("bindings.viewUnknown", { view })}
        </Banner>
      ))}
      {goneFilters.map(({ kind, filter }) => (
        <Banner
          key={`${kind}?${filter}`}
          tone="danger"
          icon={TriangleExclamationPoint}
          actions={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange(bindingsWithFilter(bindings, kind, filter))}
            >
              {t("bindings.remove")}
            </Button>
          }
        >
          {t("bindings.filterUnknown", { filter })}
        </Banner>
      ))}
    </div>
  )
}
