import {
  defineWebPlugin,
  navigate,
  type PaletteItem,
  useHost,
  workspacesAtom,
} from "@daive/sdk/web"
import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { Code, FolderCode } from "lucide-react"
import { useContext, useEffect } from "react"
import { VsCodeMessages } from "../messages.ts"
import { PLUGIN_ID, VsCode } from "../shared/index.ts"
import { AskTaker } from "./components/AskTaker.tsx"
import { BesideSide, fullScreenRouteOf } from "./components/BesideSide.tsx"
import { EditorLayer } from "./components/EditorLayer.tsx"
import { EditorsSettings } from "./components/EditorsSettings.tsx"
import { ProblemsStrip } from "./components/ProblemsStrip.tsx"
import {
  addCompanion,
  companionNow,
  editorsAtom,
  openAtOf,
  openEditor,
  opener,
  whereNow,
} from "./data/editors.ts"
import { focusShown } from "./data/places.ts"
import { offersCompanion } from "./model/asks.ts"
import { foldersOf } from "./model/folders.ts"
import { FullEditorPage } from "./pages/FullEditorPage.tsx"

/** Where this browser keeps that it offered the extension once. */
const ASKED_KEY = "daive.vscode.companionOffered"

/** Whether this browser already offered to add the extension. */
const offered = (): boolean => {
  try {
    return window.localStorage.getItem(ASKED_KEY) === "1"
  } catch {
    return true
  }
}

/**
 * At the first `⧉`, once: the offer to add the Daive extension when my editor lacks it, or to
 * update it when it is out of date (once a page).
 */
const offerCompanion = () => {
  const { registry, host } = opener
  if (registry === null || host === null) return
  const offer = offersCompanion(
    companionNow(registry),
    companionNow(registry) === "old" ? opener.offeredUpdate : offered(),
  )
  if (offer === null) return
  if (offer === "add") {
    try {
      window.localStorage.setItem(ASKED_KEY, "1")
    } catch {
      // A browser that keeps nothing asks again next time.
    }
  } else opener.offeredUpdate = true
  host.toast({
    title: VsCodeMessages.text(offer === "add" ? "companion.ask" : "companion.outOfDate"),
    action: {
      label: VsCodeMessages.text(offer === "add" ? "companion.add" : "companion.update"),
      onClick: () => addCompanion(registry, host),
    },
  })
}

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

/** What the plugin keeps mounted: the opener, and the taker of what an editor asks. */
const Background = () => (
  <>
    <Opener />
    <AskTaker />
  </>
)

/**
 * Opens `folder` where the setting says, once the server said where: beside the conversation, with
 * no session around, that is VS Code in full screen.
 */
const openFolder = (folder: string) => {
  const { registry, host } = opener
  if (registry === null) return
  if (whereNow(registry) === "beside") navigate(fullScreenRouteOf(folder, null))
  else openEditor(registry, host, folder, null, "window")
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
      // Open: `⌘E` goes into the editor, and the editor's own `⌘E` comes back to the composer.
      focus: focusShown,
      closeShortcut: ["mod+shift+e"],
      width: 0.55,
      component: BesideSide,
      // In its own window: VS Code opens there, and the page stays as it is.
      onOpen: ({ folder, open }) => {
        const { registry, host } = opener
        if (registry === null || whereNow(registry) !== "window") return "split"
        openEditor(registry, host, folder, openAtOf(open), "window")
        if (open !== null) offerCompanion()
        return "handled"
      },
    },
  ],
  pages: [
    {
      path: "/",
      component: FullEditorPage,
      title: VsCodeMessages.text("title"),
      layout: "fill",
    },
  ],
  overlays: [EditorLayer],
  palette: [
    {
      id: `${PLUGIN_ID}.folders`,
      group: VsCodeMessages.text("palette.group"),
      icon: Code,
      minQuery: 2,
      search: searchFolders,
    },
  ],
  sessionStrips: [{ id: `${PLUGIN_ID}.problems`, component: ProblemsStrip }],
  settingsSection: EditorsSettings,
  background: Background,
})
