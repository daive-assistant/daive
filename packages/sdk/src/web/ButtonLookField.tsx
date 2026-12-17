import { useId } from "react"
import type { ButtonDisplay, ButtonFile } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import {
  actionIconOf,
  BUTTON_COLOR_FACE,
  ButtonColorPicker,
  buttonColorOf,
  Field,
  IconPicker,
  Input,
  SegmentedControl,
} from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"

/** The longest label a person types: the button cuts its label at 176 px anyway. */
const LABEL_MAX = 40

const DISPLAYS: ReadonlyArray<ButtonDisplay> = ["both", "label", "icon"]

export interface ButtonLookFieldProps {
  /** The `button` of the action's file. */
  readonly value: ButtonFile | undefined
  /** The new `button`, as typed: `withButtonFile` writes it, or removes it when it says nothing. */
  readonly onChange: (button: ButtonFile) => void
  /** The action's title: the label without one of its own, the field's placeholder. */
  readonly name: string
  /** `row`: the label and the icon side by side (a page); `stacked`: one under the other (a panel). */
  readonly layout?: "row" | "stacked" | undefined
}

/**
 * "Recommended button", in an action editor's identity: what the next-step button that offers the
 * action when it is recommended on a target shows (its label and its icon, or one alone), its
 * label, its icon, its color (`ButtonLook`), and a preview of it. The field of what it does not
 * show is hidden, its value kept. Left empty, the button shows the action's title and ▶, in violet.
 */
export const ButtonLookField = ({
  value,
  onChange,
  name,
  layout = "row",
}: ButtonLookFieldProps) => {
  const t = useT(SdkWebMessages)
  const titleId = useId()
  const helpId = useId()
  const label = value?.label ?? ""
  const icon = value?.icon ?? null
  const color = value?.color ?? null
  const display = value?.display ?? "both"
  const Icon = actionIconOf(icon)
  const face = BUTTON_COLOR_FACE[buttonColorOf(color)]
  const shown = label.trim() === "" ? name : label.trim()
  const withLabel = display !== "icon"
  const withIcon = display !== "label"
  return (
    <fieldset
      aria-labelledby={titleId}
      aria-describedby={helpId}
      data-testid="button-look"
      className="flex min-w-0 flex-col gap-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span id={titleId} className="text-body font-medium text-primary">
          {t("button.title")}
        </span>
        {/* The next-step button's look (`NextStepButton`), for the eye: the fields say it all. */}
        <span aria-hidden className="flex min-w-0 items-center gap-2 text-caption text-tertiary">
          {t("button.preview")}
          <span
            data-color={buttonColorOf(color)}
            className={`${
              withLabel
                ? "inline-flex h-8 min-w-0 max-w-44 items-center gap-1.5 rounded-lg px-2.5 text-small font-medium shadow-xs"
                : "inline-flex size-8 items-center justify-center rounded-lg shadow-xs"
            } ${face}`}
          >
            {withIcon ? <Icon aria-hidden className="size-3.5 shrink-0" /> : null}
            {withLabel && shown !== "" ? <span className="truncate">{shown}</span> : null}
          </span>
        </span>
      </div>
      <p id={helpId} className="text-caption text-secondary">
        {t("button.help")}
      </p>
      <div className="flex flex-col gap-1.5">
        <span className="text-body font-medium text-primary">{t("button.display")}</span>
        <SegmentedControl<ButtonDisplay>
          aria-label={t("button.display")}
          size="sm"
          fill={layout === "stacked"}
          value={display}
          onChange={(next) => onChange({ ...value, display: next })}
          options={DISPLAYS.map((one) => ({ value: one, label: t(`button.display.${one}`) }))}
        />
      </div>
      <div
        className={layout === "row" ? "flex flex-wrap items-start gap-3" : "flex flex-col gap-3"}
      >
        {withLabel ? (
          <Field label={t("button.label")} className={layout === "row" ? "min-w-48 flex-1" : ""}>
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={label}
                maxLength={LABEL_MAX}
                placeholder={name}
                onChange={(event) => onChange({ ...value, label: event.target.value })}
              />
            )}
          </Field>
        ) : null}
        {withIcon ? (
          <Field label={t("button.icon")}>
            {(ids) => (
              <IconPicker
                id={ids.id}
                aria-labelledby={ids.labelId}
                value={icon}
                onChange={(next) => {
                  const { icon: _, ...rest } = value ?? {}
                  onChange(next === null ? rest : { ...rest, icon: next })
                }}
              />
            )}
          </Field>
        ) : null}
      </div>
      <Field label={t("button.color")}>
        {(ids) => (
          <ButtonColorPicker
            id={ids.id}
            aria-labelledby={ids.labelId}
            value={color}
            onChange={(next) => {
              const { color: _, ...rest } = value ?? {}
              onChange(next === null ? rest : { ...rest, color: next })
            }}
          />
        )}
      </Field>
    </fieldset>
  )
}
