import type { IssuesContext, OperationInfo, TargetKindInfo } from "@daive/sdk/contracts"
import {
  catalogAtom,
  type NavBadge,
  type PluginClient,
  pluginClient,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { ScriptMessages } from "../../messages.ts"
import { ScriptsPlugin } from "../../shared/plugin.ts"
import type { ScriptRpcs } from "../../shared/rpcs.ts"
import type { BufferState } from "../model/buffer.ts"

/** The plugin's id: its pages are under `/p/scripts`. */
export const PLUGIN_ID = "scripts"

/**
 * The client of this plugin's RPCs, on its own WebSocket. Its type is written: inferred, so many
 * RPCs are more than a declaration file holds.
 */
export const ScriptClient: PluginClient<RpcGroup.Rpcs<typeof ScriptRpcs>> =
  pluginClient(ScriptsPlugin)

/** Every script, followed live (a save, a file changed by hand); subscribed again once reconnected. */
export const scriptsAtom = watchAtom(ScriptClient, "WatchScripts", undefined).pipe(Atom.keepAlive)

/**
 * The sidebar's count: every script. While the scripts cannot be read, a mark says so instead of a
 * stale count.
 */
export const scriptsBadgeAtom = Atom.make((get): NavBadge | null => {
  const result = get(scriptsAtom)
  if (AsyncResult.isSuccess(result)) return { count: result.value.length, tone: "neutral" }
  return AsyncResult.isFailure(result)
    ? { count: 0, tone: "neutral", unreadable: ScriptMessages.text("list.errorTitle") }
    : null
})

/** The kinds of target a script may launch from: the catalog's, followed live. */
export const targetKindsAtom = Atom.make((get) =>
  AsyncResult.map(
    get(catalogAtom),
    (snapshot): ReadonlyArray<TargetKindInfo> => snapshot.targetKinds,
  ),
)

/** What the core checks a script as a launchable against (`launchIssuesOf`): the kinds of now. */
export const issuesContextAtom = Atom.make((get) =>
  AsyncResult.map(get(catalogAtom), (snapshot): IssuesContext => ({ kinds: snapshot.targetKinds })),
)

/**
 * The functions the plugins offer the code I write, as the catalog lists them now: what the writes
 * a script declares are checked against (`writesIssues`) and named by.
 */
export const functionsAtom = Atom.make((get) =>
  AsyncResult.map(get(catalogAtom), (snapshot): ReadonlyArray<OperationInfo> => snapshot.functions),
)

/** Reads a script's file, code and digest: when its editor opens, or reloads. */
export const scriptSourceAtom = ScriptClient.mutation("ListScriptSource")
export const saveScriptAtom = ScriptClient.mutation("SaveScript")
export const deleteScriptAtom = ScriptClient.mutation("DeleteScript")
/** "Test": a frozen copy of what the editor shows, offered to the launch dialog by its subject. */
export const testScriptAtom = ScriptClient.mutation("TestScript")

/** My drafts of new scripts, followed live. */
export const scriptDraftsAtom = watchAtom(ScriptClient, "WatchScriptDrafts", undefined).pipe(
  Atom.keepAlive,
)

/** The draft `id` as its editor follows it: its two files, its issues, or gone. */
export const scriptDraftAtom = Atom.family((id: string) =>
  watchAtom(ScriptClient, "WatchScriptDraft", { id }),
)

export const createScriptDraftAtom = ScriptClient.mutation("CreateScriptDraft")
/** The draft editor's autosave. */
export const writeScriptDraftAtom = ScriptClient.mutation("WriteScriptDraft")
export const discardScriptDraftAtom = ScriptClient.mutation("DiscardScriptDraft")
/** "Create the script": the draft's first save, under its name. */
export const saveScriptDraftAtom = ScriptClient.mutation("SaveScriptDraft")
/** The session of Claude docked beside the editor, about the draft or the script it shows. */
export const openScriptAuthorAtom = ScriptClient.mutation("OpenScriptAuthor")

/**
 * The draft this tab is saving as a script, or discarding: its page waits for where it leads
 * instead of saying that the draft is gone.
 */
export const leavingDraftAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)

/** Read again when the catalog changes: a plugin's functions, the actions, a script saved. */
const refreshedOnCatalog = Atom.makeRefreshOnSignal(catalogAtom)

/** The modules the plugins give scripts (`daive:<plugin>`), one per plugin with functions or a store. */
export const scriptModulesAtom = refreshedOnCatalog(
  ScriptClient.query("ListScriptModules", undefined),
)

/**
 * What the code editor completes the script `script` with (`daive:core`, `daive:actions`, each
 * `daive:<plugin>`, the global `Input` and `Daive`); `null`: a script not saved yet, whose `Input`
 * the editor types itself from the inputs being written.
 */
export const scriptTypesAtom = Atom.family((script: string | null) =>
  refreshedOnCatalog(ScriptClient.query("ListScriptTypes", { script })),
)

/**
 * What saving the script `name` approves beyond what its editor shows. One reading per script
 * (the client keeps one query per payload): its editor reads it again when its folder's digest
 * changes and after each of my saves of it.
 */
export const saveApprovalAtom = Atom.family((name: string) =>
  ScriptClient.query("ListSaveApproval", { name }),
)

/** The script the editor saved last and when: its row of the list glows for a moment. */
export const savedScriptAtom = Atom.make<{ readonly name: string; readonly at: number } | null>(
  null,
).pipe(Atom.keepAlive)

/**
 * The buffer of an editor while it holds changes of mine (`bufferKey`): a script's I did not save,
 * a draft's not written yet (held by a version of Claude's I did not settle, or a write that
 * failed). Kept when I go elsewhere (a test's run page, the list), taken up again when I come back.
 */
export const unsavedBufferAtom = Atom.family((_key: string) =>
  Atom.make<BufferState | null>(null).pipe(Atom.keepAlive),
)

/** The key of the editor of a script (`script:<name>`) or of a draft (`draft:<id>`). */
export const bufferKey = (subject: { readonly script: string } | { readonly draft: string }) =>
  "draft" in subject ? `draft:${subject.draft}` : `script:${subject.script}`
