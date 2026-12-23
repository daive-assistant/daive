import { actionIconOf, BUTTON_COLOR_TINT, buttonColorOf, type Tint } from "@daive/sdk/ui"
import type { IconComponent } from "@daive/sdk/web"
import type { PageDocument } from "../../shared/page.ts"

/** The icon of a page that names none. */
export const DEFAULT_ICON = "layout-dashboard"

/** How a page looks in the menu, the lists and its header. */
export const lookOf = (
  document: Pick<PageDocument, "icon" | "color"> | null,
): { readonly icon: IconComponent; readonly tint: Tint } => ({
  icon: actionIconOf(document?.icon ?? DEFAULT_ICON),
  tint: BUTTON_COLOR_TINT[buttonColorOf(document?.color)],
})
