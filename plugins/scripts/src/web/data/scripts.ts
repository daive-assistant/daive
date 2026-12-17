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
import { ScriptRpcs } from "../../shared/rpcs.ts"
import type { BufferState } from "../model/buffer.ts"

/** The plugin's id: its pages are under `/p/scripts`. */
export const PLUGIN_ID = "scripts"

/**
 * The client of this plugin's RPCs, on its own WebSocket. Its type is written: inferred, so many
 * RPCs are more than a declaration file holds.
 */
export const ScriptClient: PluginClient<RpcGroup.Rpcs<typeof ScriptRpcs>> = pluginClient(
  PLUGIN_ID,
  ScriptRpcs,
)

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
 * The buffer of the editor of the script `name` while it holds changes I did not save: kept when
 * I go elsewhere (a test's run page, the list), taken up again when I come back.
 */
export const unsavedBufferAtom = Atom.family((_name: string) =>
  Atom.make<BufferState | null>(null).pipe(Atom.keepAlive),
)
