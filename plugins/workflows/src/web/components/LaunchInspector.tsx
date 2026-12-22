import type { CatalogSnapshot } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Field, FormSection, Input, Textarea } from "@daive/sdk/ui"
import { BindingsEditor } from "@daive/sdk/web"
import { Crosshair, Tag, Wallet } from "lucide-react"
import { WorkflowsMessages } from "../../messages.ts"
import { DEFAULT_BUDGET, type WorkflowDocument } from "../../shared/document.ts"
import { useCardLook } from "./canvasNodes.ts"
import { InspectorPanel } from "./InspectorPanel.tsx"

/** The workflow's own settings, on its Launch card: what it is, what it starts from, its budget. */
export const LaunchInspector = ({
  document,
  catalog,
  onChange,
  onClose,
}: {
  readonly document: WorkflowDocument
  readonly catalog: CatalogSnapshot
  readonly onChange: (next: (now: WorkflowDocument) => WorkflowDocument) => void
  readonly onClose: () => void
}) => {
  const t = useT(WorkflowsMessages)
  const lookOf = useCardLook()
  return (
    <InspectorPanel
      label={t("editor.inspector")}
      look={lookOf("start")}
      title={t("editor.launchCard")}
      onClose={onClose}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <FormSection id="launch-what" variant="step" icon={Tag} step={1} title={t("editor.what")}>
          <div className="flex flex-col gap-4">
            <Field label={t("bench.label")}>
              {(ids) => (
                <Input
                  id={ids.id}
                  value={document.label}
                  placeholder={t("editor.untitled")}
                  onChange={(event) => {
                    const label = event.target.value
                    onChange((now) => ({ ...now, label }))
                  }}
                />
              )}
            </Field>
            <Field label={t("bench.description")}>
              {(ids) => (
                <Textarea
                  id={ids.id}
                  rows={3}
                  value={document.description ?? ""}
                  onChange={(event) => {
                    const description = event.target.value
                    onChange(({ description: _description, ...rest }) =>
                      description === "" ? rest : { ...rest, description },
                    )
                  }}
                />
              )}
            </Field>
          </div>
        </FormSection>
        <FormSection
          id="launch-from"
          variant="step"
          icon={Crosshair}
          step={2}
          title={t("editor.startsFrom")}
          description={t("editor.startsFromHelp")}
        >
          <BindingsEditor
            bindings={document.bindings ?? []}
            inputs={document.inputs ?? []}
            kinds={catalog.targetKinds}
            onChange={(bindings) =>
              onChange(({ bindings: _bindings, ...rest }) =>
                bindings.length === 0 ? rest : { ...rest, bindings },
              )
            }
            sentence={(kind) => t("editor.startsFromOne", { kind })}
          />
        </FormSection>
        <FormSection
          id="launch-budget"
          variant="step"
          icon={Wallet}
          step={3}
          title={t("editor.budget")}
          description={t("editor.budgetHelp")}
        >
          <Field label={t("bench.budget")}>
            {(ids) => (
              <Input
                id={ids.id}
                type="number"
                min={1}
                max={100}
                value={document.budget ?? DEFAULT_BUDGET}
                onChange={(event) => {
                  const typed = Number(event.target.value) || DEFAULT_BUDGET
                  const budget = Math.min(100, Math.max(1, typed))
                  onChange(({ budget: _budget, ...rest }) =>
                    budget === DEFAULT_BUDGET ? rest : { ...rest, budget },
                  )
                }}
              />
            )}
          </Field>
        </FormSection>
      </div>
    </InspectorPanel>
  )
}
