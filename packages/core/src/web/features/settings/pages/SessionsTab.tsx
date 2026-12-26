import { type Effort, PARK_AFTER_MINUTES, type Preferences, pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  GroupLabel,
  InlineStatus,
  ListSkeleton,
  PreferenceCard,
  PreferenceRow,
  Select,
} from "@daive/sdk/ui"
import { loadableOf, usePageContext } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { useId } from "react"
import { EFFORT_LABELS, EFFORTS, MODELS, SessionsWebMessages } from "../../sessions/index.ts"
import { CheckWords } from "../components/CheckWords.tsx"
import { SessionModeSelect } from "../components/SessionModeSelect.tsx"
import { SettingsFrame } from "../components/SettingsFrame.tsx"
import { useImmediate } from "../components/useImmediate.tsx"
import { WholeNumber } from "../components/WholeNumber.tsx"
import { WorktreeDefaults } from "../components/WorktreeDefaults.tsx"
import { preferencesAtom } from "../data/preferences.ts"
import { SettingsWebMessages } from "../messages.ts"
import {
  CLAUDE_CODE_EFFORT,
  CLAUDE_CODE_MODEL,
  effortChoiceOf,
  modelChoiceOf,
  modelChoices,
  parkMinutesOf,
  sessionsPatch,
} from "../model/sessionDefaults.ts"

/** How long a request waits for me before it parks: a number of minutes. */
const ParkDelay = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(SettingsWebMessages)
  const bounds = { min: PARK_AFTER_MINUTES.min, max: PARK_AFTER_MINUTES.max }
  return (
    <WholeNumber
      saved={preferences.sessions.parkAfterMinutes}
      parse={parkMinutesOf}
      patchOf={(parkAfterMinutes) => sessionsPatch(preferences, { parkAfterMinutes })}
      title={t("parkAfter")}
      help={t("parkAfterHelp")}
      invalidText={t("parkAfterInvalid", bounds)}
      unit={t("minutes")}
    />
  )
}

/**
 * The defaults of a new session and the worktrees of a new workspace, once my preferences are
 * read: each choice of a list applies at once, what is typed with the bar under it.
 */
const SessionsForm = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(SettingsWebMessages)
  const words = useT(SessionsWebMessages)
  const model = useImmediate<string>(preferences, (chosen) => ({ model: chosen }))
  const effort = useImmediate<Effort | typeof CLAUDE_CODE_EFFORT>(preferences, (chosen) => ({
    effort: chosen,
  }))
  const newId = useId()
  const waitId = useId()
  const checksId = useId()
  const worktreesId = useId()
  const saved = preferences.sessions.model
  const aliases = MODELS.map((one) => one.value)
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <GroupLabel as="h2" id={newId} hint={t("newSessionHelp")}>
          {t("newSession")}
        </GroupLabel>
        <PreferenceCard aria-labelledby={newId}>
          <PreferenceRow
            title={t("permissionMode")}
            description={t("permissionModeHelp")}
            control={<SessionModeSelect preferences={preferences} />}
          />
          <PreferenceRow
            title={t("model")}
            description={t("modelHelp")}
            control={
              <>
                <InlineStatus state={model.state} />
                <Select<string>
                  aria-label={t("model")}
                  value={model.pending ?? modelChoiceOf(saved)}
                  onChange={(next) => void model.change(next)}
                  options={modelChoices(saved, aliases).map((value) => ({
                    value,
                    label:
                      value === CLAUDE_CODE_MODEL
                        ? t("modelClaudeCode")
                        : (MODELS.find((one) => one.value === value)?.label ?? value),
                  }))}
                  className="w-64"
                />
              </>
            }
          />
          <PreferenceRow
            title={t("effort")}
            description={t("effortHelp")}
            control={
              <>
                <InlineStatus state={effort.state} />
                <Select<Effort | typeof CLAUDE_CODE_EFFORT>
                  aria-label={t("effort")}
                  value={effort.pending ?? effortChoiceOf(preferences.sessions.effort)}
                  onChange={(next) => void effort.change(next)}
                  options={[
                    { value: CLAUDE_CODE_EFFORT, label: t("effortClaudeCode") },
                    ...EFFORTS.map((value) => ({ value, label: words(EFFORT_LABELS[value]) })),
                  ]}
                  className="w-64"
                />
              </>
            }
          />
        </PreferenceCard>
      </section>
      <section className="flex flex-col gap-2">
        <GroupLabel as="h2" id={waitId} hint={t("waitingHelp")}>
          {t("waiting")}
        </GroupLabel>
        <ParkDelay preferences={preferences} />
      </section>
      <section className="flex flex-col gap-2" aria-labelledby={checksId}>
        <GroupLabel as="h2" id={checksId} hint={t("checksHelp")}>
          {t("checks")}
        </GroupLabel>
        <CheckWords preferences={preferences} />
      </section>
      <section className="flex flex-col gap-2" aria-labelledby={worktreesId}>
        <GroupLabel as="h2" id={worktreesId} hint={t("worktreesHelp")}>
          {t("worktrees")}
        </GroupLabel>
        <WorktreeDefaults preferences={preferences} />
      </section>
    </div>
  )
}

/**
 * `#/settings/sessions`: the defaults of a new session, how long a request waits for me, and the
 * worktrees of a new workspace.
 */
const SessionsTab = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.sessions") },
  })
  const t = useT(SettingsWebMessages)
  const preferences = useAtomValue(preferencesAtom)
  return (
    <SettingsFrame title={t("sessions")} description={t("sessionsIntro")}>
      <AsyncContent
        state={loadableOf(preferences)}
        skeleton={<ListSkeleton rows={3} />}
        errorTitle={t("preferencesReadFailed")}
      >
        {(value) => <SessionsForm preferences={value} />}
      </AsyncContent>
    </SettingsFrame>
  )
}

export default SessionsTab
