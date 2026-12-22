import { Bot, FileText, Rocket, ShieldCheck } from "lucide-react"
import { useState } from "react"
import {
  Field,
  FormActionBar,
  Input,
  IssueList,
  PreviewCard,
  Section,
  SegmentedControl,
  Step,
  Steps,
  Textarea,
  useWizard,
  Wizard,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"

/** A form one step at a time: a step of one section, one of two, and the last, which sums up. */
export const WizardSection = () => {
  const t = useT(MoreGalleryMessages)
  const wizard = useWizard(["identity", "work", "review"], null)
  const [intent, setIntent] = useState<"create" | "edit">("create")
  const [name, setName] = useState("review")
  const [instructions, setInstructions] = useState("")
  const issues = name === "review" ? [t("nameIssue")] : []
  const preview = (
    <PreviewCard title={t("atLaunch")} icon={Rocket}>
      <Steps>
        <Step number={1} title={t("stepInputs")}>
          {t("stepInputsBody")}
        </Step>
        <Step number={2} title={t("stepClaude")} muted={instructions === ""} />
      </Steps>
    </PreviewCard>
  )
  return (
    <Section title={t("wizard")}>
      <div className="flex flex-col gap-4">
        <SegmentedControl<"create" | "edit">
          aria-label={t("wizardIntent")}
          value={intent}
          onChange={setIntent}
          options={[
            { value: "create", label: t("wizardCreate") },
            { value: "edit", label: t("wizardEdit") },
          ]}
        />
        <Wizard
          {...wizard}
          intent={intent}
          aside={preview}
          steps={[
            {
              id: "identity",
              title: t("sectionIdentity"),
              summary: name,
              sections: [
                {
                  id: "wizard-identity",
                  title: t("sectionIdentity"),
                  description: t("sectionIdentityHelp"),
                  icon: FileText,
                  docs: <p>{t("docsBody")}</p>,
                  status: issues.length > 0 ? { issues: issues.length } : "done",
                  children: (
                    <div data-field="name" className="flex flex-col gap-2">
                      <Field label={t("nameLabel")}>
                        {(ids) => (
                          <Input
                            id={ids.id}
                            aria-describedby={ids.describedBy}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                          />
                        )}
                      </Field>
                      <IssueList issues={issues} />
                    </div>
                  ),
                },
              ],
            },
            {
              id: "work",
              title: t("wizardWork"),
              description: t("wizardWorkHelp"),
              summary: instructions,
              sections: [
                {
                  id: "wizard-instructions",
                  title: t("sectionInstructions"),
                  description: t("sectionInstructionsHelp"),
                  icon: Bot,
                  status: instructions === "" ? "pending" : "done",
                  children: (
                    <Field label={t("instructionsLabel")}>
                      {(ids) => (
                        <Textarea
                          id={ids.id}
                          aria-describedby={ids.describedBy}
                          mono
                          value={instructions}
                          onChange={(event) => setInstructions(event.target.value)}
                        />
                      )}
                    </Field>
                  ),
                },
                {
                  id: "wizard-limits",
                  title: t("sectionLimits"),
                  description: t("sectionLimitsHelp"),
                  icon: ShieldCheck,
                  optional: true,
                  status: "empty",
                  children: (
                    <span className="text-small text-secondary">{t("stepScriptBody")}</span>
                  ),
                },
              ],
            },
            {
              id: "review",
              title: t("wizardReview"),
              description: t("wizardReviewHelp"),
            },
          ]}
          footer={({ previous, next, acts }) => (
            <FormActionBar
              persistent
              width="full"
              dirty={name !== "review" || instructions !== ""}
              issueCount={issues.length}
              onShowIssues={() => wizard.reveal("identity", "[data-field=name]")}
              idleHint={t("newHint")}
              previous={previous}
              next={next}
              showSave={acts}
              saveLabel={t("create")}
              saveWhenClean
              onSave={() => {}}
              onDiscard={() => {
                setName("review")
                setInstructions("")
              }}
            />
          )}
        />
      </div>
    </Section>
  )
}
