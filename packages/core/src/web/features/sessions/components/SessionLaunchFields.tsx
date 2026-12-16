import type { Effort, PermissionMode } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Disclosure, Field, Input, SegmentedControl, Select, Textarea } from "@daive/sdk/ui"
import { Cpu, Gauge } from "lucide-react"
import { useId, useRef } from "react"
import { SessionsWebMessages } from "../messages.ts"
import type { SessionLaunch } from "../model/launchModel.ts"
import {
  DEFAULT_MODEL,
  EFFORT_LABELS,
  EFFORTS,
  MODELS,
  MODES,
  takesEffort,
} from "../model/sessionsModel.ts"
import { SessionPreview } from "./SessionPreview.tsx"

const DEFAULT_EFFORT = "default"

/**
 * The new session dialog's body: the name, focused; the mode as a segmented control with the
 * chosen mode's sentence, the model and the effort as compact selects on the same row; where it
 * will work and how it starts, live; the first message folded away. No "Default" marks beyond
 * the selects' own: the values are the defaults of my settings.
 */
export const SessionLaunchFields = ({
  workspace,
  value,
  onChange,
}: {
  /** The workspace picked, for the place it will work in. */
  readonly workspace: string | null
  readonly value: SessionLaunch
  readonly onChange: (next: SessionLaunch) => void
}) => {
  const t = useT(SessionsWebMessages)
  const ids = useId()
  const messageRef = useRef<HTMLTextAreaElement | null>(null)
  const set = (patch: Partial<SessionLaunch>) => onChange({ ...value, ...patch })
  const chosenMode = MODES.find((one) => one.value === value.permissionMode) ?? MODES[0]
  const effortTaken = takesEffort(value.model)
  const written = value.message.trim() !== ""

  return (
    <div className="flex flex-col gap-5" data-testid="session-launch-fields">
      <Field label={t("launchName")} help={t("launchNameHint")}>
        {(field) => (
          <Input
            id={field.id}
            aria-describedby={field.describedBy}
            value={value.title}
            onChange={(event) => set({ title: event.target.value })}
            placeholder={t("launchNamePlaceholder")}
            spellCheck={false}
            autoComplete="off"
            data-autofocus
          />
        )}
      </Field>
      {/* One row: the mode at its width, the model and the effort in what is left; the mode's
          sentence under them. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-end gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-body font-medium text-primary">{t("mode")}</span>
          <SegmentedControl<PermissionMode>
            aria-label={t("mode")}
            aria-describedby={`${ids}-mode-hint`}
            size="sm"
            value={value.permissionMode}
            onChange={(permissionMode) => set({ permissionMode })}
            options={MODES.map((one) => ({ value: one.value, label: t(one.label) }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${ids}-model`} className="text-body font-medium text-primary">
            {t("model")}
          </label>
          <Select<string>
            id={`${ids}-model`}
            size="sm"
            icon={Cpu}
            value={value.model}
            onChange={(model) => set(takesEffort(model) ? { model } : { model, effort: null })}
            options={[
              {
                value: DEFAULT_MODEL,
                label: t("modelDefault"),
                description: t("modelDefaultHint"),
              },
              ...MODELS.map((one) => ({ value: one.value, label: one.label })),
            ]}
            className="w-full"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${ids}-effort`} className="text-body font-medium text-primary">
            {t("effort")}
          </label>
          <Select<Effort | typeof DEFAULT_EFFORT>
            id={`${ids}-effort`}
            size="sm"
            icon={Gauge}
            title={effortTaken ? undefined : t("effortNotTaken")}
            disabled={!effortTaken}
            value={effortTaken ? (value.effort ?? DEFAULT_EFFORT) : DEFAULT_EFFORT}
            onChange={(effort) => set({ effort: effort === DEFAULT_EFFORT ? null : effort })}
            options={[
              { value: DEFAULT_EFFORT, label: t("effortDefaultLabel") },
              ...EFFORTS.map((effort) => ({ value: effort, label: t(EFFORT_LABELS[effort]) })),
            ]}
            className="w-full"
          />
        </div>
        {chosenMode === undefined ? null : (
          <p id={`${ids}-mode-hint`} className="col-span-3 text-small text-secondary">
            {t(chosenMode.description)}
          </p>
        )}
      </div>
      <div data-testid="launch-preview">
        <SessionPreview workspace={workspace} startsNow={written} />
      </div>
      <Disclosure
        title={t("firstMessageNow")}
        meta={written ? t("firstMessageWritten") : undefined}
        defaultOpen={written}
        // Opened, it is to write: the cursor goes there once it unfolds.
        onOpenChange={(open) => {
          if (open) requestAnimationFrame(() => messageRef.current?.focus())
        }}
      >
        {/* Aligned with the fields above, not under the fold's title. */}
        <div className="-ml-6 flex flex-col gap-1.5">
          <Textarea
            ref={messageRef}
            aria-label={t("launchMessage")}
            aria-describedby={`${ids}-message-help`}
            value={value.message}
            onChange={(event) => set({ message: event.target.value })}
            autosize={{ minRows: 4, maxRows: 12 }}
          />
          <p id={`${ids}-message-help`} className="text-small text-secondary">
            {t("launchMessageHint")}
          </p>
        </div>
      </Disclosure>
    </div>
  )
}
