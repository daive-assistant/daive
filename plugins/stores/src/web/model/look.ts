import { actionIconOf, BUTTON_COLOR_TINT, buttonColorOf, type Tint } from "@daive/sdk/ui"
import type { IconComponent } from "@daive/sdk/web"
import type { StoreDocument } from "../../shared/store.ts"

/** The icon of a store that names none. */
export const DEFAULT_ICON = "database"

/** How a store looks in the menu, the lists and its headers. */
export const lookOf = (
  document: Pick<StoreDocument, "icon" | "color"> | null,
): { readonly icon: IconComponent; readonly tint: Tint } => ({
  icon: actionIconOf(document?.icon ?? DEFAULT_ICON),
  tint: BUTTON_COLOR_TINT[buttonColorOf(document?.color)],
})

/** The tints of the values of a choice, neighbours told apart. */
const CHOICE_TINTS: ReadonlyArray<Tint> = [
  "sky",
  "emerald",
  "amber",
  "rose",
  "violet",
  "teal",
  "orange",
  "fuchsia",
]

/** The tint of a value of a choice, by its place in the schema; none for one it no longer has. */
export const choiceTint = (choice: ReadonlyArray<string>, value: string): Tint | undefined => {
  const at = choice.indexOf(value)
  return at < 0 ? undefined : CHOICE_TINTS[at % CHOICE_TINTS.length]
}
