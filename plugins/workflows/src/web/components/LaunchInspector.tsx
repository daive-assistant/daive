import {
  type CatalogSnapshot,
  type Issue,
  issueText,
  restrictedTo,
  withInMenus,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Field, FormSection, Input, IssueList, Textarea } from "@daive/sdk/ui"
import { BindingsEditor, InMenusSwitch, WorkspacesField } from "@daive/sdk/web"
import { ArrowUpFromLine, Crosshair, Send, Tag, TextCursorInput, Wallet } from "lucide-react"
import { WorkflowsMessages } from "../../messages.ts"
import { DEFAULT_BUDGET, type WorkflowDocument } from "../../shared/document.ts"
import { useCardLook } from "./canvasNodes.ts"
import { type Change, FieldsEditor } from "./FieldsEditor.tsx"
import { InspectorPanel } from "./InspectorPanel.tsx"
import { OutputsEditor } from "./OutputsEditor.tsx"
import { WritesEditor } from "./WritesEditor.tsx"

/**
 * The workflow's own settings, on its Launch card: what it is, what it starts from, what I give it
 * at launch, what it gives once over, which of its writes ask me, its budget.
 */
export const LaunchInspector = ({
  bench,
  kept,
  document,
  catalog,
  issues,
  onChange,
  onClose,
}: {
  /** The draft it edits. */
  readonly bench: string
  /** The workflow it shows as it is kept, unchanged; `null`: a draft, or one I am changing. */
  readonly kept: string | null
  readonly document: WorkflowDocument
  readonly catalog: CatalogSnapshot
  /** The problems of the workflow itself (`inputs.0.default`, `outputs.report`). */
  readonly issues: ReadonlyArray<Issue>
  readonly onChange: Change
  readonly onClose: () => void
}) => {
  const t = useT(WorkflowsMessages)
  const lookOf = useCardLook()
  const issuesOf = (part: "inputs" | "outputs" | "writes") =>
    issues.filter((issue) => issue.at?.startsWith(`${part}.`) === true)
  const statusOf = (part: "inputs" | "outputs" | "writes") => {
    const count = issuesOf(part).length
    return count === 0 ? undefined : { issues: count }
  }
  return (
    <InspectorPanel
      label={t("editor.inspector")}
      look={lookOf("start")}
      title={t("editor.launchCard")}
      onClose={onClose}
    >
      {/* `relative`: what is only read aloud in it stays in it, and never makes the page scroll. */}
      <div className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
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
                    onChange((now) => ({ ...now, label }), "launch:label")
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
                    onChange(
                      ({ description: _description, ...rest }) =>
                        description === "" ? rest : { ...rest, description },
                      "launch:description",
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
          <InMenusSwitch
            value={document.inMenus}
            onChange={(inMenus) => onChange((now) => withInMenus(now, inMenus))}
          />
          <WorkspacesField
            value={document.workspaces ?? []}
            onChange={(workspaces) => onChange((now) => restrictedTo(now, workspaces))}
          />
        </FormSection>
        <FormSection
          id="launch-inputs"
          variant="step"
          icon={TextCursorInput}
          step={3}
          title={t("editor.inputs")}
          description={t("editor.inputsHelp")}
          status={statusOf("inputs")}
        >
          <FieldsEditor
            bench={bench}
            document={document}
            form={null}
            issues={issues}
            at="inputs"
            onChange={onChange}
          />
        </FormSection>
        <FormSection
          id="launch-outputs"
          variant="step"
          icon={ArrowUpFromLine}
          step={4}
          title={t("editor.outputs")}
          description={t("editor.outputsHelp")}
          status={statusOf("outputs")}
        >
          <OutputsEditor document={document} catalog={catalog} onChange={onChange} />
          <IssueList
            className="mt-3"
            issues={issuesOf("outputs").map((issue, index) => (
              <TextView key={index} text={issueText(issue)} />
            ))}
          />
        </FormSection>
        <FormSection
          id="launch-writes"
          variant="step"
          icon={Send}
          step={5}
          title={t("editor.writes")}
          description={t("editor.writesHelp")}
          status={statusOf("writes")}
        >
          <WritesEditor
            kept={kept}
            document={document}
            catalog={catalog}
            issues={issuesOf("writes")}
            onChange={onChange}
          />
        </FormSection>
        <FormSection
          id="launch-budget"
          variant="step"
          icon={Wallet}
          step={6}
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
                  onChange(
                    ({ budget: _budget, ...rest }) =>
                      budget === DEFAULT_BUDGET ? rest : { ...rest, budget },
                    "launch:budget",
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
