import type { RunStepHead, TrustedValue } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { FormSection } from "@daive/sdk/ui"
import { FlaskConical, History } from "lucide-react"
import type { ReactNode } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { HeadFacts, Values } from "./StepPanel.tsx"

/**
 * The « Try » of a step: running up to it, what becomes of it on the next try, and what it was
 * given and gave on the last one.
 */
export const StepTry = ({
  notes,
  actions,
  head,
  last,
}: {
  /** What the draft says of the step's next try: never run, one item only, it changed. */
  readonly notes: ReactNode
  /** Run to here, Run the other items. */
  readonly actions: ReactNode
  /** Where the last try is with it; `null` when it did not reach it. */
  readonly head: RunStepHead | null
  readonly last: {
    readonly inputs: Readonly<Record<string, TrustedValue>>
    readonly outputs: Readonly<Record<string, TrustedValue>>
  } | null
}) => {
  const t = useT(WorkflowsMessages)
  return (
    <div className="flex flex-col gap-3">
      <FormSection
        id="step-try"
        variant="step"
        icon={FlaskConical}
        title={t("editor.tryIt")}
        description={t("editor.tryItHelp")}
      >
        <div className="flex flex-col gap-3">
          {notes}
          {actions}
        </div>
      </FormSection>
      {head === null ? null : (
        <FormSection id="step-last" variant="step" icon={History} title={t("editor.trySteps")}>
          <div className="flex flex-col gap-4">
            <HeadFacts head={head} />
            {last === null ? null : (
              <>
                <Values title={t("panel.gets")} values={last.inputs} tone="input" />
                <Values title={t("panel.gave")} values={last.outputs} tone="output" />
              </>
            )}
          </div>
        </FormSection>
      )}
    </div>
  )
}
