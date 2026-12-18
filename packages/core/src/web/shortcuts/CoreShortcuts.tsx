import type { Text } from "@daive/sdk/i18n"
import { type ShortcutGroup, ShortcutSheet } from "@daive/sdk/ui"
import { navigate, paletteAtom, type ShortcutSpec, useSlots } from "@daive/sdk/web"
import { useAtom, useAtomSet } from "@effect/atom-react"
import { useEffect, useMemo, useSyncExternalStore } from "react"
import { newSession } from "../features/catalog/index.ts"
import { deskOverlayAtom } from "../features/desk/index.ts"
import { quotaMenuAtom } from "../features/sessions/index.ts"
import { ShellMessages } from "../messages.ts"
import { shortcutSheetAtom } from "../shell/state.ts"
import { useToggleSidebar } from "../shell/useToggleSidebar.ts"
import {
  CORE_BINDINGS,
  type CoreShortcutId,
  GO_TO,
  SHORTCUT_GROUPS,
  type ShortcutGroupId,
} from "./model/bindings.ts"
import { displayOf } from "./model/keys.ts"
import { registeredShortcuts, registerShortcut, subscribeShortcuts } from "./registry.ts"

type LabelKey = `shortcut${Capitalize<CoreShortcutId>}`

const labelOf = (id: CoreShortcutId): Text =>
  ShellMessages.text(`shortcut${id.charAt(0).toUpperCase()}${id.slice(1)}` as LabelKey)

const GROUP_TITLES: Readonly<Record<ShortcutGroupId, Text>> = {
  everywhere: ShellMessages.text("groupEverywhere"),
  lists: ShellMessages.text("groupLists"),
  session: ShellMessages.text("groupSession"),
  dialogs: ShellMessages.text("groupDialogs"),
}

/** The prefix of what the core registers, to tell it from the pages' and the plugins'. */
const CORE = "core."

/**
 * Registers the core's global shortcuts with what they do, and the plugins' (`shortcuts` of
 * `defineWebPlugin`), for as long as the shell is mounted.
 */
const useCoreShortcuts = () => {
  const { shortcuts: contributed } = useSlots()
  const setPalette = useAtomSet(paletteAtom)
  const setSheet = useAtomSet(shortcutSheetAtom)
  const setDeskOverlay = useAtomSet(deskOverlayAtom)
  const setQuotaMenu = useAtomSet(quotaMenuAtom)
  const toggleSidebar = useToggleSidebar()
  useEffect(() => {
    const runs: Partial<Record<CoreShortcutId, () => void>> = {
      palette: () => setPalette((open) => (open === null ? "all" : null)),
      sheet: () => setSheet(true),
      // The launch dialog of the core's session, on the workspace I used last.
      newSession: () => newSession(),
      sidebar: toggleSidebar,
      deskOverlay: () => setDeskOverlay(true),
      quotaMenu: () => setQuotaMenu(true),
    }
    const removers = CORE_BINDINGS.filter((binding) => binding.scope === "global").map(
      (binding) => {
        const to = GO_TO[binding.id]
        const run = runs[binding.id] ?? (to === undefined ? undefined : () => navigate(to))
        return run === undefined
          ? () => {}
          : registerShortcut({
              id: `${CORE}${binding.id}`,
              keys: binding.keys,
              scope: "global",
              group: GROUP_TITLES[binding.group],
              label: labelOf(binding.id),
              run,
            })
      },
    )
    return () => {
      for (const remove of removers) remove()
    }
  }, [setPalette, setSheet, setDeskOverlay, setQuotaMenu, toggleSidebar])
  useEffect(() => {
    const removers = contributed.map(({ plugin, value }) =>
      registerShortcut({ ...value, id: `${plugin}.${value.id}` }),
    )
    return () => {
      for (const remove of removers) remove()
    }
  }, [contributed])
}

/** A group's title as a key: the same `Text` from two pages lands in one group. */
const keyOfText = (text: Text): string => JSON.stringify(text)

/**
 * What the `?` sheet lists: every core shortcut by its group (the ones a list or a dialog handles
 * itself included, so that the sheet says every key that works), then what the pages and the
 * plugins registered, by their own group.
 */
const sheetGroups = (registered: ReadonlyArray<ShortcutSpec>): ReadonlyArray<ShortcutGroup> => {
  const core = SHORTCUT_GROUPS.map(
    (group): ShortcutGroup => ({
      id: group,
      title: GROUP_TITLES[group],
      shortcuts: CORE_BINDINGS.filter((binding) => binding.group === group).map((binding) => ({
        id: binding.id,
        label: labelOf(binding.id),
        keys: displayOf(binding.keys[0] ?? ""),
        alternatives: binding.keys.slice(1).map(displayOf),
      })),
    }),
  )
  const others = new Map<string, { title: Text; specs: Array<ShortcutSpec> }>()
  for (const spec of registered) {
    if (spec.id.startsWith(CORE)) continue
    const key = keyOfText(spec.group)
    const group = others.get(key) ?? { title: spec.group, specs: [] }
    group.specs.push(spec)
    others.set(key, group)
  }
  return [
    ...core,
    ...[...others.entries()].map(
      ([key, group]): ShortcutGroup => ({
        id: key,
        title: group.title,
        shortcuts: group.specs.map((spec) => ({
          id: spec.id,
          label: spec.label,
          keys: displayOf(spec.keys[0] ?? ""),
          alternatives: spec.keys.slice(1).map(displayOf),
        })),
      }),
    ),
  ]
}

/** The core's shortcuts and the `?` sheet, mounted once by the shell. */
export const CoreShortcuts = () => {
  useCoreShortcuts()
  const [open, setOpen] = useAtom(shortcutSheetAtom)
  const registered = useSyncExternalStore(subscribeShortcuts, registeredShortcuts)
  const groups = useMemo(() => sheetGroups(registered), [registered])
  return <ShortcutSheet open={open} onOpenChange={setOpen} groups={groups} />
}
