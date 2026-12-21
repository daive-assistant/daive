import type { Effort, PermissionMode, Session, SessionOptions } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Popover, Select } from "@daive/sdk/ui"
import {
  ChevronDown,
  ClipboardList,
  Cpu,
  FilePen,
  Gauge,
  type LucideIcon,
  ShieldQuestionMark,
  Zap,
} from "lucide-react"
import { SessionsWebMessages } from "../../messages.ts"
import {
  DEFAULT_MODEL,
  EFFORT_LABELS,
  EFFORTS,
  MODELS,
  MODES,
  modelChoiceOf,
  modelOptionsOf,
  takesEffort,
} from "../../model/sessionsModel.ts"

const DEFAULT_EFFORT = "default"

/** Each mode's icon. */
export const MODE_ICONS: Readonly<Record<PermissionMode, LucideIcon>> = {
  default: ShieldQuestionMark,
  acceptEdits: FilePen,
  auto: Zap,
  plan: ClipboardList,
}

/** Model, effort and mode of a session, as selects with their icons. */
export const OptionsControls = ({
  session,
  onChange,
  mode = true,
  size = "md",
  stacked = false,
}: {
  readonly session: Session
  readonly onChange: (options: SessionOptions) => void
  /** Whether the mode is offered too; a plugin's panel offers model and effort only. */
  readonly mode?: boolean
  /** `sm` in a tile's header. */
  readonly size?: "sm" | "md"
  /** One under the other, as the header's button opens them. */
  readonly stacked?: boolean
}) => {
  const t = useT(SessionsWebMessages)
  const model = modelChoiceOf(session.model)
  // When a change applies: the answer under way keeps its own.
  const timing = session.status === "running" ? t("appliesNextWorking") : t("appliesNext")
  const effortTaken = takesEffort(model)
  return (
    <div className={stacked ? "flex flex-col gap-2" : "flex flex-wrap items-center gap-2"}>
      <Select<string>
        size={size}
        icon={Cpu}
        title={timing}
        aria-label={t("model")}
        value={model}
        onChange={(chosen) => onChange(modelOptionsOf(chosen))}
        options={[
          {
            value: DEFAULT_MODEL,
            label: t("modelDefault"),
            description: t("modelDefaultHint"),
          },
          ...MODELS.map((one) => ({ value: one.value, label: one.label })),
        ]}
      />
      <Select<Effort | typeof DEFAULT_EFFORT>
        size={size}
        icon={Gauge}
        title={effortTaken ? timing : t("effortNotTaken")}
        aria-label={t("effort")}
        disabled={!effortTaken}
        value={effortTaken ? (session.effort ?? DEFAULT_EFFORT) : DEFAULT_EFFORT}
        onChange={(effort) => onChange({ effort: effort === DEFAULT_EFFORT ? null : effort })}
        options={[
          { value: DEFAULT_EFFORT, label: t("effortDefaultLabel") },
          ...EFFORTS.map((effort) => ({
            value: effort,
            label: t("effortLabel", { effort: t(EFFORT_LABELS[effort]) }),
          })),
        ]}
      />
      {mode ? (
        <Select<PermissionMode>
          size={size}
          icon={MODE_ICONS[session.permissionMode]}
          title={session.grant.shadow ? t("dryRunSession") : timing}
          aria-label={t("mode")}
          disabled={session.grant.shadow}
          value={session.permissionMode}
          onChange={(permissionMode) => onChange({ permissionMode })}
          options={MODES.map((mode) => ({
            value: mode.value,
            label: t(mode.label),
            description: t(mode.description),
            icon: MODE_ICONS[mode.value],
          }))}
        />
      ) : null}
    </div>
  )
}

/**
 * The session's model, effort and mode in one button of the header (`Opus · High · Ask me`), its
 * mode's icon first; it opens their selects. In a narrow header, its icon alone, its words as its
 * name and tooltip.
 */
export const OptionsButton = ({
  session,
  onChange,
}: {
  readonly session: Session
  readonly onChange: (options: SessionOptions) => void
}) => {
  const t = useT(SessionsWebMessages)
  const model = modelChoiceOf(session.model)
  const words = [
    MODELS.find((one) => one.value === model)?.label ?? t("optionsDefaultModel"),
    takesEffort(model) && session.effort !== null ? t(EFFORT_LABELS[session.effort]) : null,
    t(MODES.find((one) => one.value === session.permissionMode)?.label ?? "modeDefault"),
  ]
    .filter((word) => word !== null)
    .join(" · ")
  const Icon = MODE_ICONS[session.permissionMode]
  return (
    <Popover
      align="end"
      className="w-72 p-3"
      aria-label={t("optionsTitle")}
      trigger={
        <button
          type="button"
          title={t("optionsHint", { options: words })}
          aria-label={t("optionsHint", { options: words })}
          data-testid="session-options"
          className="flex h-7 min-w-0 shrink items-center gap-1.5 rounded-md px-2 text-small text-secondary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-focus aria-expanded:bg-selected aria-expanded:text-accent"
        >
          <Icon aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate whitespace-nowrap @max-[36rem]:hidden">{words}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        </button>
      }
    >
      <div className="flex flex-col gap-2">
        <p className="text-small font-medium text-primary">{t("optionsTitle")}</p>
        <OptionsControls session={session} onChange={onChange} stacked />
      </div>
    </Popover>
  )
}
