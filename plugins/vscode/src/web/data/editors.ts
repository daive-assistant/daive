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
 * The app's registry and host, as the plugin's `background` keeps them: what `onOpen` and the
 * palette, which are no components, open VS Code with. Empty until the shell mounts it.
 */
export const opener: {
  registry: AtomRegistry.AtomRegistry | null
  host: Host | null
} = { registry: null, host: null }
