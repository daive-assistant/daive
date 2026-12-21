import type { Host, SideOpen } from "@daive/sdk/web"
import { pluginClient, watchAtom } from "@daive/sdk/web"
import { Effect, Exit } from "effect"
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity"
import { VsCodeMessages } from "../../messages.ts"
import { type EditorsState, type OpenAt, VsCode } from "../../shared/index.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const VsCodeClient = pluginClient(VsCode)

/** The editors of this machine and where VS Code opens: one subscription, alive across pages. */
export const editorsAtom = watchAtom(VsCodeClient, "WatchEditors", undefined).pipe(Atom.keepAlive)

/** Opens a folder in VS Code, on a file when given. */
export const openEditorAtom = VsCodeClient.mutation("OpenEditor")

/** Looks for the programs again. */
export const checkEditorsAtom = VsCodeClient.mutation("CheckEditors")

/** Stops VS Code beside the conversation. */
export const stopBesideAtom = VsCodeClient.mutation("StopBeside")

/**
 * Where a frame of `folder` beside the conversation points, for one run of code-server: the key is
 * `<run>\n<folder>`, so that a new start asks again (a new secret behind the same port).
 */
export const frameAtom = Atom.family((key: string) => {
  const folder = key.slice(key.indexOf("\n") + 1)
  return VsCodeClient.query("OpenEditor", { folder, at: null, where: "beside" })
})

/** The key of `frameAtom` for `folder` in the run `run`. */
export const frameKeyOf = (run: string, folder: string): string => `${run}\n${folder}`

/** The frame's address: on the page's own host name, so that it stays the same site. */
export const frameUrlOf = (
  hostname: string,
  frame: { readonly port: number; readonly path: string },
): string => `http://${hostname}:${frame.port}${frame.path}`

/** Adds the Daive extension to my editor: only my click calls it. */
export const addCompanionAtom = VsCodeClient.mutation("AddCompanion")

/** Copies my VS Code settings again into the profile beside the conversation. */
export const copySettingsAtom = VsCodeClient.mutation("UseMySettings")

/**
 * Copies my VS Code settings again, from outside a component: through the app's registry, its
 * outcome told by a toast.
 */
export const copyMySettings = (registry: AtomRegistry.AtomRegistry, host: Host | null): void => {
  const release = registry.mount(copySettingsAtom)
  registry.set(copySettingsAtom, { payload: undefined })
  void Effect.runPromiseExit(
    AtomRegistry.getResult(registry, copySettingsAtom, { suspendOnWaiting: true }),
  ).then((exit) => {
    release()
    if (host === null) return
    if (Exit.isSuccess(exit)) {
      host.toast({
        title: VsCodeMessages.text("settings.copiedNow", { count: exit.value.copied }),
        tone: "success",
      })
      return
    }
    const refused = Exit.findErrorOption(exit)
    host.toast({
      title: VsCodeMessages.text("settings.copyFailed"),
      ...(refused._tag === "Some" && refused.value._tag === "Refused"
        ? { body: refused.value.message }
        : {}),
      tone: "danger",
    })
  })
}

/** Says that this page got the focus: the next ask of an editor is its. */
export const focusedAtom = VsCodeClient.mutation("Focused")

/** What the editors ask of the page `client`: the latest ask, each with an id of its own. */
export const asksAtom = Atom.family((client: string) =>
  watchAtom(VsCodeClient, "WatchEditorAsks", { client }),
)

/** The errors an open window sees on the lines Claude wrote in a session's files. */
export const problemsAtom = Atom.family((session: string) =>
  watchAtom(VsCodeClient, "WatchProblems", { session }),
)

/** What a card asked to open, as the server reads it. Pure. */
export const openAtOf = (open: SideOpen | null): OpenAt | null =>
  open === null
    ? null
    : {
        file: open.path,
        line: open.line ?? null,
        column: open.column ?? null,
        endLine: null,
        find: open.find ?? null,
        diffWith: open.diffWith ?? null,
        toolUse: open.toolUse ?? null,
      }

/** Where VS Code opens now, `null` while the server has not said. */
export const whereNow = (registry: AtomRegistry.AtomRegistry): EditorsState["where"] | null => {
  const state = registry.get(editorsAtom)
  return AsyncResult.isSuccess(state) ? state.value.where : null
}

/**
 * Opens `folder` in VS Code, on `at`, where `where` says, from outside a component as well (a
 * side's `onOpen`, the palette): through the app's registry, a failure told by a toast.
 */
export const openEditor = (
  registry: AtomRegistry.AtomRegistry,
  host: Host | null,
  folder: string,
  at: OpenAt | null,
  where: EditorsState["where"],
): void => {
  const release = registry.mount(openEditorAtom)
  registry.set(openEditorAtom, { payload: { folder, at, where } })
  void Effect.runPromiseExit(
    AtomRegistry.getResult(registry, openEditorAtom, { suspendOnWaiting: true }),
  ).then((exit) => {
    release()
    if (Exit.isSuccess(exit) || host === null) return
    const refused = Exit.findErrorOption(exit)
    host.toast({
      title: VsCodeMessages.text("open.failed"),
      ...(refused._tag === "Some" && refused.value._tag === "Refused"
        ? { body: refused.value.message }
        : {}),
      tone: "danger",
    })
  })
}

/**
 * Adds the Daive extension to my editor from outside a component (a toast's button): through the
 * app's registry, its outcome told by a toast.
 */
export const addCompanion = (registry: AtomRegistry.AtomRegistry, host: Host | null): void => {
  const release = registry.mount(addCompanionAtom)
  registry.set(addCompanionAtom, { payload: undefined })
  void Effect.runPromiseExit(
    AtomRegistry.getResult(registry, addCompanionAtom, { suspendOnWaiting: true }),
  ).then((exit) => {
    release()
    if (host === null) return
    if (Exit.isSuccess(exit)) {
      host.toast({ title: VsCodeMessages.text("companion.added"), tone: "success" })
      return
    }
    const refused = Exit.findErrorOption(exit)
    host.toast({
      title: VsCodeMessages.text("companion.addFailed"),
      ...(refused._tag === "Some" && refused.value._tag === "Refused"
        ? { body: refused.value.message }
        : {}),
      tone: "danger",
    })
  })
}

/** Whether my editor's extension is missing or out of date, `null` while unknown. */
export const companionNow = (
  registry: AtomRegistry.AtomRegistry,
): "missing" | "old" | "current" | "unknown" | null => {
  const state = registry.get(editorsAtom)
  return AsyncResult.isSuccess(state) ? (state.value.mine?.companion ?? null) : null
}

/**
 * The app's registry and host, as the plugin's `background` keeps them: what `onOpen` and the
 * palette, which are no components, open VS Code with. Empty until the shell mounts it.
 */
export const opener: {
  registry: AtomRegistry.AtomRegistry | null
  host: Host | null
  /** Whether this page already offered to update the extension. */
  offeredUpdate: boolean
} = { registry: null, host: null, offeredUpdate: false }
