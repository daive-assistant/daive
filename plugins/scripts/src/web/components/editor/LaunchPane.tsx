import {
  isOutsideWorkspaces,
  type PlacementRule,
  recommendable,
  restrictedTo,
  withInMenus,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { RadioGroup, Select, Switch } from "@daive/sdk/ui"
import { BindingsEditor, InMenusSwitch, RecommendedStages, WorkspacesField } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ScriptMessages } from "../../../messages.ts"
import { targetKindsAtom } from "../../data/scripts.ts"
import { withPlacement } from "../../model/draft.ts"
import type { PaneProps } from "./shared.tsx"

/** A heading inside the section: 14 px, medium. */
const SubHeading = ({ children }: { readonly children: string }) => (
  <h3 className="text-body font-medium text-primary">{children}</h3>
)

/**
 * Location, as an agent's: where it runs (the workspace's folder, an isolated copy named after an
 * input, or the target's branch when one of its kinds has one).
 */
const PlacementField = ({ draft, change, errorAt }: PaneProps) => {
  const t = useT(ScriptMessages)
  const read = useAtomValue(targetKindsAtom)
  const kinds = AsyncResult.isSuccess(read) ? read.value : []
  const { file } = draft
  const placement: PlacementRule = file.placement ?? { _tag: "Here" }
  const branched = file.bindings.some(
    (binding) => kinds.find((one) => one.kind === binding.kind)?.hasBranch === true,
  )
  const set = (tag: PlacementRule["_tag"], name?: string) =>
    change((current) => ({ ...current, file: withPlacement(current.file, tag, name) }))
  const issues = errorAt("placement")
  return (
    <section className="flex flex-col gap-3" aria-label={t("editor.placementHeading")}>
      <SubHeading>{t("editor.placementHeading")}</SubHeading>
      <RadioGroup<PlacementRule["_tag"]>
        aria-label={t("editor.placementHeading")}
        variant="cards"
        columns={3}
        value={placement._tag}
        onChange={(tag) =>
          set(
            tag,
            tag === "Isolated"
              ? file.inputs.find((one) => one.type === "string" || one.type === "branch")?.name
              : undefined,
          )
        }
        options={[
          { value: "Here", label: t("editor.placeHere"), description: t("editor.placeHereHelp") },
          {
            value: "Isolated",
            label: t("editor.placeIsolated"),
            description: t("editor.placeIsolatedHelp"),
          },
          {
            value: "TargetBranch",
            label: t("editor.placeTargetBranch"),
            description: t("editor.placeTargetBranchHelp"),
            disabledReason:
              branched || placement._tag === "TargetBranch"
                ? undefined
                : t("editor.placeTargetBranchNone"),
          },
        ]}
      />
      {placement._tag !== "Isolated" ? null : (
        <div className="flex flex-wrap items-center gap-2 text-body text-primary">
          <span>{t("editor.placeIsolatedName")}</span>
          <Select
            size="sm"
            className="w-56"
            aria-label={t("editor.placeIsolatedName")}
            value={placement.name ?? "-"}
            onChange={(value) => set("Isolated", value === "-" ? undefined : value)}
            options={[
              { value: "-", label: t("editor.placeIsolatedNameNone") },
              ...file.inputs.map((one) => ({ value: one.name, label: one.name })),
            ]}
          />
        </div>
      )}
      {issues === undefined ? null : <p className="text-small text-danger">{issues}</p>}
      <p className="text-small text-secondary">{t("editor.placementHint")}</p>
    </section>
  )
}

/**
 * Launch: a card per kind of target with its switch, the table that fills each input from the
 * target, then the stages where it is the next step (the same editor as an agent's), and where
 * it runs: in which workspaces and in which folder of theirs, or in none at all.
 */
export const LaunchPane = (panes: PaneProps) => {
  const { draft, change } = panes
  const t = useT(ScriptMessages)
  const read = useAtomValue(targetKindsAtom)
  const kinds = AsyncResult.isSuccess(read) ? read.value : []
  const { bindings, inputs } = draft.file
  const setBindings = (next: typeof bindings) =>
    change((current) => ({ ...current, file: { ...current.file, bindings: next } }))
  const anywhere = isOutsideWorkspaces(draft.file)
  const issues = panes.errorAt("bindings")
  // Said where the switch is: with it on, neither the workspaces nor the location are shown.
  const placementIssues = anywhere
    ? (panes.errorAt("placement") ?? panes.errorAt("workspaces"))
    : undefined
  const staged = bindings.some((binding) => recommendable(binding, kinds))
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3" aria-label={t("editor.targetsHeading")}>
        <SubHeading>{t("editor.targetsHeading")}</SubHeading>
        <BindingsEditor
          bindings={bindings}
          inputs={inputs}
          kinds={kinds}
          onChange={setBindings}
          sentence={(kind) => t("editor.targetSentence", { kind })}
          none={t(anywhere ? "editor.noTargetsAnywhere" : "editor.noTargets")}
          noInputs={t("editor.noInputsToFill")}
        />
        {issues === undefined ? null : <p className="text-small text-danger">{issues}</p>}
      </section>
      <InMenusSwitch
        value={draft.file.inMenus}
        onChange={(inMenus) =>
          change((current) => ({ ...current, file: withInMenus(current.file, inMenus) }))
        }
      />
      <section className="flex flex-col gap-3" aria-label={t("editor.workspaceHeading")}>
        <SubHeading>{t("editor.workspaceHeading")}</SubHeading>
        <Switch
          checked={anywhere}
          onChange={(on) =>
            change((current) => ({
              ...current,
              file: withPlacement(current.file, on ? "NoWorkspace" : "Here"),
            }))
          }
          label={t("editor.needsNoWorkspace")}
          description={t("editor.needsNoWorkspaceHelp")}
        />
        {placementIssues === undefined ? null : (
          <p className="text-small text-danger">{placementIssues}</p>
        )}
      </section>
      {anywhere ? null : (
        <WorkspacesField
          value={draft.file.workspaces ?? []}
          onChange={(workspaces) =>
            change((current) => ({ ...current, file: restrictedTo(current.file, workspaces) }))
          }
        />
      )}
      {staged ? (
        <section className="flex flex-col gap-3" aria-label={t("editor.recommendHeading")}>
          <SubHeading>{t("editor.recommendHeading")}</SubHeading>
          <RecommendedStages bindings={bindings} kinds={kinds} onChange={setBindings} />
          <p className="text-small text-secondary">{t("editor.recommendHint")}</p>
        </section>
      ) : null}
      {anywhere ? null : <PlacementField {...panes} />}
    </div>
  )
}
