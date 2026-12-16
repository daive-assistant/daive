import { Check } from "lucide-react"
import { RadioGroup as RadixRadioGroup } from "radix-ui"
import { useState } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import {
  BUTTON_COLOR_FACE,
  BUTTON_COLORS,
  type ButtonColor,
  buttonColorEntry,
  DEFAULT_BUTTON_COLOR,
} from "./buttonColors.ts"

export interface ButtonColorPickerProps {
  /** A name of `BUTTON_COLORS`; `null`: the default, violet. */
  readonly value: string | null
  /** `null` when violet is picked: the default needs no name. */
  readonly onChange: (name: string | null) => void
  /** The first swatch's `id`, which a `<label for>` points to. */
  readonly id?: string | undefined
  /** The label that names it (a `Field`'s `labelId`). */
  readonly "aria-labelledby"?: string | undefined
  readonly "aria-describedby"?: string | undefined
}

/**
 * A color among `BUTTON_COLORS`, for an action's next-step button: a row of round swatches (Radix:
 * the arrows move and pick), the chosen one marked with a check, not by its color alone; the name
 * of the one under the pointer, else of the chosen one, follows them. A name the list does not
 * hold (written by hand) shows as violet and stays until another is picked.
 */
export const ButtonColorPicker = ({
  value,
  onChange,
  id,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
}: ButtonColorPickerProps) => {
  const t = useT(ComponentsMessages)
  const chosen = buttonColorEntry(value ?? DEFAULT_BUTTON_COLOR) ?? BUTTON_COLORS[0]
  const [shown, setShown] = useState<ButtonColor | null>(null)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <RadixRadioGroup.Root
        value={chosen.name}
        onValueChange={(next) => onChange(next === DEFAULT_BUTTON_COLOR ? null : next)}
        orientation="horizontal"
        loop
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        data-testid="button-color"
        className="flex flex-wrap items-center gap-1.5"
        onPointerLeave={() => setShown(null)}
      >
        {BUTTON_COLORS.map((color, index) => (
          <RadixRadioGroup.Item
            key={color.name}
            id={index === 0 ? id : undefined}
            value={color.name}
            aria-label={t(color.label)}
            title={t(color.label)}
            onPointerEnter={() => setShown(color)}
            className={cx(
              "inline-flex size-6 items-center justify-center rounded-full shadow-xs ring-1 ring-current/15 ring-inset",
              "transition-transform duration-fast motion-safe:hover:scale-110",
              "data-[state=checked]:ring-2 data-[state=checked]:ring-current/40",
              BUTTON_COLOR_FACE[color.name],
              focusRing,
            )}
          >
            <RadixRadioGroup.Indicator>
              <Check aria-hidden className="size-3.5" strokeWidth={3} />
            </RadixRadioGroup.Indicator>
          </RadixRadioGroup.Item>
        ))}
      </RadixRadioGroup.Root>
      <span aria-hidden className="text-caption text-secondary">
        {t((shown ?? chosen).label)}
      </span>
    </div>
  )
}
