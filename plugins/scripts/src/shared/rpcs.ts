import {
  DeclaredStore,
  DraftId,
  DraftSummary,
  Issue,
  literal,
  type OperationInfo,
  Refused,
  Subject,
  secretWriteOf,
  Text,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ScriptMessages } from "../messages.ts"
import { ScriptFile, ScriptInfo, ScriptName, scriptModuleOf, writesOf } from "./script.ts"

/** A script as its editor reads it: its file, its program's code and the folder's digest. */
export const ScriptSource = Schema.Struct({
  name: ScriptName,
  file: ScriptFile,
  code: Schema.String,
  /** `ScriptInfo.digest`: what a save names as its `base`. */
  digest: Schema.String,
})
export type ScriptSource = typeof ScriptSource.Type

/** A write a script declares (`ScriptFile.writes`), as a card or the editor names it. */
export const DeclaredWrite = Schema.Struct({
  /** The function: `gitlab.add_labels`; or a request with a secret: `POST https://…`. */
  function: Schema.String,
  /** What it does, as its plugin says it; the function's id when no plugin offers it. */
  label: Text,
})
export type DeclaredWrite = typeof DeclaredWrite.Type

/** The writes `file` declares, each with the label it has among `functions`. */
export const declaredWritesOf = (
  file: Pick<ScriptFile, "writes">,
  functions: ReadonlyArray<Pick<OperationInfo, "id" | "label">>,
): ReadonlyArray<DeclaredWrite> =>
  writesOf(file).map((id) => ({
    function: id,
    label:
      functions.find((one) => one.id === id)?.label ??
      (secretWriteOf(id) === null ? literal(id) : ScriptMessages.text("writes.request")),
  }))

/**
 * What a save in the editor approves beyond the code it shows: the writes the script may then make
 * without asking me, and the other files of the folder that count in its digest, as they are on
 * disk, with which of them changed since I last approved the folder on this machine.
 */
export const SaveApproval = Schema.Struct({
  /** The digest of the folder they were read in (`ScriptInfo.digest`). */
  digest: Schema.String,
  /** I never approved this folder on this machine: every file is new to me. */
  unseen: Schema.Boolean,
  /**
   * I approved this folder on this machine as it is on disk now, every file of it. Otherwise a
   * save approves it, even one that changes nothing the editor shows.
   */
  approved: Schema.Boolean,
  /**
   * The files the editor shows (`script.json`, `script.ts`) changed on disk since I last approved
   * the folder, in that order (every one when `unseen`).
   */
  shownChanged: Schema.Array(Schema.String),
  /** By path, in the order of their paths; none when the folder holds only what the editor shows. */
  others: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      /** Changed or added since I last approved the folder (every one when `unseen`). */
      changed: Schema.Boolean,
    }),
  ),
  /**
   * The writes `script.json` declares on disk. An editor whose draft says otherwise names the
   * draft's (`declaredWritesOf`): they are what its save writes, and approves.
   */
  writes: Schema.Array(DeclaredWrite),
})
export type SaveApproval = typeof SaveApproval.Type

/**
 * A function of a plugin's module (`daive:<plugin>`): one function of the catalog, called with
 * `(target, input)`, or `(input)` for one that takes no target.
 */
export const ScriptFunction = Schema.Struct({
  /** What the module exports it as: `postReview`. */
  name: Schema.String,
  /** Its name in the catalog, and in `ScriptFile.writes`: `gitlab.post_review`. */
  function: Schema.String,
  /** The kind of target it works on, or belongs to when it takes none. */
  kind: Schema.String,
  targetless: Schema.Boolean,
  label: Text,
  /** In English, as the function describes itself. */
  description: Schema.String,
  /**
   * It writes: a call asks me first, on a preview of what leaves, unless the script declares it in
   * `writes` and I approved its folder.
   */
  writes: Schema.Boolean,
})
export type ScriptFunction = typeof ScriptFunction.Type

/** A module a plugin gives scripts, made from its functions and its store. */
export const ScriptModule = Schema.Struct({
  plugin: Schema.String,
  /** The plugin's name, as its manifest says it. */
  name: Schema.String,
  /** `daive:<plugin>`. */
  specifier: Schema.String,
  functions: Schema.Array(ScriptFunction),
  /** What the module exports as `store`, as the plugin declares it; `null`: it keeps none. */
  store: Schema.NullOr(DeclaredStore),
})
export type ScriptModule = typeof ScriptModule.Type

/**
 * The name a module exports the function `id` as: the part after the plugin, in camel case
 * (`gitlab.get_merge_request` gives `getMergeRequest`).
 */
export const functionNameOf = (id: string): string => {
  const local = id.slice(id.indexOf(".") + 1)
  const [first = "", ...rest] = local.split("_").filter((part) => part !== "")
  return first + rest.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** What a plugin's module exports its store as. */
export const STORE_EXPORT = "store"

/** What the catalog says the plugins give scripts. */
export interface PluginOffers {
  readonly functions: ReadonlyArray<OperationInfo>
  readonly stores: ReadonlyArray<DeclaredStore>
}

/** What the module of a plugin exports: each function under its name, and its store. */
export interface PluginOffer {
  readonly functions: ReadonlyMap<string, OperationInfo>
  readonly store: DeclaredStore | null
}

/**
 * What `plugin` gives scripts among `offers`, its functions in the order given: two that would
 * have one name keep the first, and one named as the store gives way to it.
 */
export const pluginOfferOf = (plugin: string, offers: PluginOffers): PluginOffer => {
  const store = offers.stores.find((one) => one.plugin === plugin && one.kinds.length > 0) ?? null
  const functions = new Map<string, OperationInfo>()
  for (const one of offers.functions) {
    const name = functionNameOf(one.id)
    if (one.plugin !== plugin || !IDENTIFIER.test(name) || functions.has(name)) continue
    if (store !== null && name === STORE_EXPORT) continue
    functions.set(name, one)
  }
  return { functions, store }
}

/** The module of `plugin` (named `name`), as the editor lists it. */
export const scriptModuleOfPlugin = (
  plugin: string,
  name: string,
  { functions, store }: PluginOffer,
): ScriptModule => ({
  plugin,
  name,
  specifier: scriptModuleOf(plugin),
  store,
  functions: [...functions].map(([exported, one]) => ({
    name: exported,
    function: one.id,
    kind: one.kind,
    targetless: one.targetless === true,
    label: one.label,
    description: one.description,
    writes: one.effect === "write",
  })),
})

/** A module the editor resolves by its specifier: `daive:core`, `daive:actions`, `daive:<plugin>`. */
export const ScriptTypeLibrary = Schema.Struct({
  specifier: Schema.String,
  /** Its file, absolute: where the `.types` project of VS Code points the specifier too. */
  path: Schema.String,
  content: Schema.String,
})
export type ScriptTypeLibrary = typeof ScriptTypeLibrary.Type

/** A declaration file every file of a script's folder sees, with its absolute path. */
export const ScriptTypeFile = Schema.Struct({
  path: Schema.String,
  content: Schema.String,
})
export type ScriptTypeFile = typeof ScriptTypeFile.Type

/**
 * What the editor completes a script with: every module a script imports by specifier, and the
 * declarations every file of its folder sees (the global types `Input` and `Daive`, a minimal
 * Node).
 */
export const ScriptTypes = Schema.Struct({
  libraries: Schema.Array(ScriptTypeLibrary),
  files: Schema.Array(ScriptTypeFile),
})
export type ScriptTypes = typeof ScriptTypes.Type

/**
 * A draft of a new script as its editor follows it (`WatchScriptDraft`): a folder of the plugin's
 * data (`drafts/<id>/`) that Claude and the editor write, with no name until its first save. Or
 * gone: saved as the script `savedAs`, or thrown away (`null`).
 */
export const ScriptDraftState = Schema.TaggedUnion({
  Draft: {
    id: Schema.String,
    /** Its `script.json`; `emptyScriptFile` while it cannot be read (an issue says why). */
    file: ScriptFile,
    /** Its `script.ts`; `""` while there is none. */
    code: Schema.String,
    /**
     * What a write of the editor names as its `base` (`WriteScriptDraft`): those two files as read
     * here. The other files of the folder do not count: Claude may add one while I type.
     */
    base: Schema.String,
    /**
     * The digest of its whole folder as read here, Daive's own files aside: what `SaveScriptDraft`
     * names, so that a save approves only the folder I was shown.
     */
    digest: Schema.String,
    /**
     * What keeps it from being saved or tested, as a saved script's: its fields, its folder's (a
     * missing program, a link), and its declared writes against the functions of now. Never one of
     * its name, which it does not have yet.
     */
    issues: Schema.Array(Issue),
    /** Its other files, by path from the folder, in the order of their paths (helpers Claude wrote). */
    others: Schema.Array(Schema.String),
  },
  Gone: { savedAs: Schema.NullOr(ScriptName) },
})
export type ScriptDraftState = typeof ScriptDraftState.Type

/** What the scripts' pages ask the plugin's server side. Running a script is a launch of `script`. */
export class ScriptRpcs extends RpcGroup.make(
  /** Every script, by name, at once and then on every change (a save, a file edited by hand). */
  Rpc.make("WatchScripts", { success: Schema.Array(ScriptInfo), stream: true }),
  Rpc.make("ListScriptSource", {
    payload: { name: ScriptName },
    success: ScriptSource,
    error: Refused,
  }),
  /**
   * Saves the script `name` (renamed from `previous`). `base`: the digest the editor started
   * from; another one on disk refuses with `refused.changedOnDisk` unless `force`. Refused with
   * its issues, by field, when it has any; the name is checked again before any file is touched.
   * A save is my gesture: it also approves the folder as saved, so that an automation may start
   * the script alone, and let it make the writes `file` declares without asking me. Not while one
   * of them names no function that writes today: the save then approves nothing.
   */
  Rpc.make("SaveScript", {
    payload: {
      previous: Schema.NullOr(ScriptName),
      name: ScriptName,
      file: ScriptFile,
      code: Schema.String,
      base: Schema.NullOr(Schema.String),
      force: Schema.Boolean,
    },
    success: ScriptInfo,
    error: Refused,
  }),
  /**
   * What saving the script `name` would approve beyond its code: its declared writes, its other
   * files, and which of them changed since I last approved its folder.
   */
  Rpc.make("ListSaveApproval", {
    payload: { name: ScriptName },
    success: SaveApproval,
    error: Refused,
  }),
  /** Deletes the script's folder; its past runs stay. */
  Rpc.make("DeleteScript", { payload: { name: ScriptName }, error: Refused }),
  /** The modules the plugins of the project give scripts, one per plugin with functions or a store. */
  Rpc.make("ListScriptModules", { success: Schema.Array(ScriptModule) }),
  /**
   * What the editor completes the script `script` with; `null`: a script not saved yet (its
   * `Input` is empty until the editor types it from the inputs being written).
   */
  Rpc.make("ListScriptTypes", {
    payload: { script: Schema.NullOr(ScriptName) },
    success: ScriptTypes,
    error: Refused,
  }),
  /** My drafts of new scripts, the latest change first, at once and on every change. */
  Rpc.make("WatchScriptDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  /**
   * My first change of a new script (a starter, a copy), or my first message to Claude about it:
   * its draft on disk (`<data>/drafts/<id>/`) holding `file` and `code` (the web makes them, and
   * the `id`). Opening "New script" or "Create with Claude" calls nothing. Asked again with the
   * same `id`, it gives the draft already there, as it is. `from`: a script whose other files the
   * draft starts with too (a copy). `origin` says what it was made from, for the list
   * (`starter:blank`, `copy:<name>`, `claude`).
   */
  Rpc.make("CreateScriptDraft", {
    payload: {
      id: DraftId,
      file: ScriptFile,
      code: Schema.String,
      from: Schema.NullOr(ScriptName),
      origin: Schema.NullOr(Schema.String),
    },
    success: ScriptDraftState.cases.Draft,
    error: Refused,
  }),
  /** The draft `id`, at once and on every change (Claude writes in it); `Gone` last. */
  Rpc.make("WatchScriptDraft", {
    payload: { id: DraftId },
    success: ScriptDraftState,
    error: Refused,
    stream: true,
  }),
  /**
   * Writes `file` and `code` in the draft `id` (the editor's autosave): its `script.json`, the keys
   * Daive does not know kept, and its `script.ts`. `base`: the draft's `base` the editor read,
   * refused when either file changed since (Claude wrote); `null` writes over them ("Keep mine").
   */
  Rpc.make("WriteScriptDraft", {
    payload: {
      id: DraftId,
      file: ScriptFile,
      code: Schema.String,
      base: Schema.NullOr(Schema.String),
    },
    success: ScriptDraftState,
    error: Refused,
  }),
  /** Throws the draft `id` away: its folder goes, and so does what Claude wrote in it. */
  Rpc.make("DiscardScriptDraft", { payload: { id: DraftId }, error: Refused }),
  /**
   * The first save of the draft `id` as the script `name`, with `file` and `code` as the editor
   * shows them: refused as `SaveScript` refuses a new script (its issues, a name taken), while
   * Claude is in a turn in it, and when its folder is no longer the `digest` the editor last read
   * (Claude wrote a file since: the editor shows it, then I save again). Its folder becomes
   * `scripts/<name>/`, whole (the helpers Claude wrote with it), the draft goes, and its
   * conversations with Claude follow the script. A save is my gesture: the folder is approved as
   * saved, as `SaveScript` approves it.
   */
  Rpc.make("SaveScriptDraft", {
    payload: {
      id: DraftId,
      name: ScriptName,
      file: ScriptFile,
      code: Schema.String,
      digest: Schema.String,
    },
    success: ScriptInfo,
    error: Refused,
  }),
  /**
   * "Test", in the editor's bar: a frozen copy of what the editor shows (`file` and `code`, saved
   * or not) with the other files of the folder as they are on disk, of my script `script` or of the
   * draft `draft` (one of the two). It is judged as a saved script is, refused with its issues;
   * otherwise it is offered as an action of its own that only I launch, by hand, whose `subject`
   * the web opens the launch dialog on. Its run is a real run of the script, titled as a test: it
   * approves nothing, every write it makes asks me, declared or not, and it reads the script's
   * state without ever writing it. With `example`, a script launched on targets is tested on a
   * made-up one, in no workspace: I pick neither.
   */
  Rpc.make("TestScript", {
    payload: {
      script: Schema.NullOr(ScriptName),
      draft: Schema.NullOr(DraftId),
      file: ScriptFile,
      code: Schema.String,
      example: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ subject: Subject }),
    error: Refused,
  }),
  /**
   * Opens a session of Claude docked beside the editor ("Claude", "Create with Claude"), tied to
   * what the editor shows: the draft `draft`, or my script `script`. It writes that folder itself,
   * and nothing else: no shell, no other script's folder, and nothing it writes is approved. One
   * of the two is given; a folder holding a link is refused.
   */
  Rpc.make("OpenScriptAuthor", {
    payload: {
      script: Schema.NullOr(ScriptName),
      draft: Schema.optionalKey(DraftId),
      /** The session's name, in the person's words, as the web says it (`dock.title`). */
      title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(120))),
      /**
       * A new conversation. Without it, the latest one still open about the same draft or script
       * is taken up again, so that a new tab does not pile up sessions.
       */
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
) {}
