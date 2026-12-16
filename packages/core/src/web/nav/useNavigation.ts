import { type Contributed, type NavigationEntry, useSlots } from "@daive/sdk/web"

/** The plugins' entries of the sidebar: what the sidebar and the palette's pages both list. */
export const useNavigation = (): ReadonlyArray<Contributed<NavigationEntry>> =>
  useSlots().navigation
