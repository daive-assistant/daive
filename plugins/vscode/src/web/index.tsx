import { defineWebPlugin, type PaletteItem, useHost, workspacesAtom } from "@daive/sdk/web"
import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { Code, FolderCode } from "lucide-react"
import { useContext, useEffect } from "react"
import { VsCodeMessages } from "../messages.ts"
import { PLUGIN_ID, VsCode } from "../shared/index.ts"
import { BesideMissing } from "./components/BesideMissing.tsx"
import { EditorsSettings } from "./components/EditorsSettings.tsx"
import { editorsAtom, openAtOf, openEditor, opener, whereNow } from "./data/editors.ts"
import { foldersOf } from "./model/folders.ts"

/**
 * Mounted once by the shell: keeps the editors' state followed, and hands the app's registry and
 * host to what opens VS Code outside a component (`onOpen`, the palette). Draws nothing.
 */
const Opener = () => {
  const registry = useContext(RegistryContext)
  const host = useHost()
  useAtomValue(editorsAtom)
  useEffect(() => {
    opener.registry = registry
    opener.host = host
    return () => {
      if (opener.registry === registry) {
        opener.registry = null
        opener.host = null
      }
    }
  }, [registry, host])
  return null
}

/** Opens `folder` where the setting says, once the server said where. */
const openFolder = (folder: string) => {
  const { registry, host } = opener
  if (registry === null) return
  openEditor(registry, host, folder, null, whereNow(registry) ?? "window")
}

/** « VS Code: api »: the workspaces whose name holds what is typed, from two letters. */
const searchFolders = Atom.family((query: string) =>
  Atom.make((get) =>
    AsyncResult.map(get(workspacesAtom), (workspaces) =>
      foldersOf(
        workspaces.filter((workspace) => workspace.available),
        query,
      ).map(
        (folder): PaletteItem => ({
          key: `${PLUGIN_ID}:${folder.path}`,
          title: VsCodeMessages.text("palette.folder", { name: folder.name }),
          meta: folder.path,
          icon: FolderCode,
          keywords: [folder.name],
          run: () => openFolder(folder.path),
        }),
      ),
    ),
  ),
)

export default defineWebPlugin(VsCode, {
  sessionSides: [
    {
      id: PLUGIN_ID,
      title: VsCodeMessages.text("title"),
      icon: Code,
      openLabel: VsCodeMessages.text("side.open"),
      closeLabel: VsCodeMessages.text("side.close"),
      openFileLabel: VsCodeMessages.text("side.openFile"),
      shortcut: ["mod+e"],
      component: BesideMissing,
      // In its own window: VS Code opens there, and the page stays as it is.
      onOpen: ({ folder, open }) => {
        const { registry, host } = opener
        if (registry === null || whereNow(registry) !== "window") return "split"
        openEditor(registry, host, folder, openAtOf(open), "window")
        return "handled"
      },
    },
  ],
  palette: [
    {
      id: `${PLUGIN_ID}.folders`,
      group: VsCodeMessages.text("palette.group"),
      icon: Code,
      minQuery: 2,
      search: searchFolders,
    },
  ],
  settingsSection: EditorsSettings,
  background: Opener,
})
