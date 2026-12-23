import {
  type CatalogSnapshot,
  coreCatalogs,
  type DeclaredStore,
  Effort,
  fieldValueOf,
  type Issue,
  isDaivePage,
  isRequired,
  issueText,
  type Launchable,
  type Need,
  parseTargetKey,
  type Run,
  type Subject,
  type TargetKindInfo,
  type TargetRef,
  type TargetSnapshot,
  type Text,
  Value,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { Exit, Schema } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { ASK_LIMITS, SCRIPT_KIND, SCRIPT_LIMITS } from "../../shared/script.ts"

/**
 * What a script asks Daive, as text: the names of its calls (the runtime's, `src/runtime/index.ts`,
 * which the server never imports: they are mirrored here), what each one's arguments must be, and
 * what a script reads back of a run, an action, a target. Everything a script reads is English: it
 * is the message of what its `await` throws, or data of its program. Pure.
 */

/** The calls of `daive:core` and of the plugins' functions, as the runtime names them. */
export const CALLS = {
  notify: "core.notify",
  recordEvent: "core.record_event",
  actions: "core.actions",
  launch: "core.launch",
  run: "core.run",
  runWait: "core.run_wait",
  kinds: "core.kinds",
  targets: "core.targets",
  target: "core.target",
  stateGet: "core.state_get",
  stateSet: "core.state_set",
  stateDelete: "core.state_delete",
  stateAll: "core.state_all",
  ask: "core.ask",
  stores: "core.stores",
  storeGet: "core.store_get",
  storeRows: "core.store_rows",
  storeCount: "core.store_count",
  storeRefresh: "core.store_refresh",
  /** `secrets.fetch`: a request that names secrets of mine, made by the vault. */
  secretFetch: "core.secret_fetch",
  /** Every function of a generated `daive:<plugin>` (`src/runtime/functions.ts`). */
  function: "@function",
} as const

// --- Arguments -----------------------------------------------------------------------------------

export const NotifyArgs = Schema.Struct({
  title: Schema.String,
  body: Schema.optionalKey(Schema.String),
  level: Schema.optionalKey(Schema.Literals(["info", "success", "attention", "error"])),
  href: Schema.optionalKey(Schema.String),
})
export type NotifyArgs = typeof NotifyArgs.Type

export const RecordEventArgs = Schema.Struct({
  name: Schema.String,
  inputs: Schema.Record(Schema.String, Value),
})

export const LaunchArgs = Schema.Struct({
  script: Schema.optionalKey(Schema.String),
  action: Schema.optionalKey(Schema.Struct({ kind: Schema.String, name: Schema.String })),
  /** References (`team/api!42`), never objects. */
  targets: Schema.Array(Schema.String),
  inputs: Schema.Record(Schema.String, Value),
})
export type LaunchArgs = typeof LaunchArgs.Type

export const RunArgs = Schema.Struct({ id: Schema.String })

export const RunWaitArgs = Schema.Struct({ id: Schema.String, timeout: Schema.Number })

export const TargetsArgs = Schema.Struct({
  kind: Schema.String,
  view: Schema.optionalKey(Schema.String),
  filter: Schema.optionalKey(Schema.String),
  stage: Schema.optionalKey(Schema.String),
  limit: Schema.optionalKey(Schema.Number),
})
export type TargetsArgs = typeof TargetsArgs.Type

export const TargetArgs = Schema.Struct({
  reference: Schema.String,
  kind: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
})
export type TargetArgs = typeof TargetArgs.Type

export const StateKeyArgs = Schema.Struct({ key: Schema.String })

export const StateSetArgs = Schema.Struct({ key: Schema.String, value: Value })

export const AskArgs = Schema.Struct({
  prompt: Schema.String,
  /** Seconds. */
  timeout: Schema.optionalKey(Schema.Number),
  model: Schema.optionalKey(Schema.String),
  effort: Schema.optionalKey(Effort),
  /** A JSON Schema: the answer is then JSON that fits it. */
  schema: Schema.optionalKey(Schema.Unknown),
})
export type AskArgs = typeof AskArgs.Type

export const StoreGetArgs = Schema.Struct({
  kind: Schema.String,
  id: Schema.Union([Schema.String, Schema.Number]),
})

export const StoreQueryArgs = Schema.Struct({
  kind: Schema.String,
  where: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
  ),
  source: Schema.optionalKey(Schema.String),
  limit: Schema.optionalKey(Schema.Number),
})

export const SecretFetchArgs = Schema.Struct({
  method: Schema.String,
  url: Schema.String,
  headers: Schema.Record(Schema.String, Schema.String),
  /** In base64: a request's body is bytes. */
  body: Schema.NullOr(Schema.String),
})
export type SecretFetchArgs = typeof SecretFetchArgs.Type

export const StoreRefreshArgs = Schema.Struct({ source: Schema.String })

export const FunctionArgs = Schema.Struct({
  id: Schema.String,
  /** A reference, or `null` for the run's own target. */
  target: Schema.NullOr(Schema.String),
  input: Schema.Record(Schema.String, Value),
})
export type FunctionArgs = typeof FunctionArgs.Type

/** What reading a call's arguments gives: them, or why not, in English. */
export type ReadArgs<A> =
  | { readonly _tag: "Read"; readonly args: A }
  | { readonly _tag: "Wrong"; readonly error: string }

const oneLine = (text: string, most: number): string => {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > most ? `${flat.slice(0, most)}…` : flat
}

/** The arguments of the call `tool`, read as `schema`. */
export const readArgs = <S extends Schema.Top & { readonly DecodingServices: never }>(
  schema: S,
  tool: string,
  args: unknown,
): ReadArgs<S["Type"]> => {
  const decoded = Schema.decodeUnknownExit(schema)(args)
  if (Exit.isSuccess(decoded)) return { _tag: "Read", args: decoded.value }
  const error = Exit.findErrorOption(decoded)
  const why = error._tag === "Some" ? `: ${oneLine(error.value.message, 400)}` : "."
  return { _tag: "Wrong", error: `${tool} was called with arguments Daive cannot read${why}` }
}

// --- English --------------------------------------------------------------------------------------

/**
 * `Text` as a script reads it, in English: a literal as written, a key of the core or of this
 * plugin rendered, and a key of another plugin as the key itself (a program reads it, not a person).
 */
export const englishReader = () => {
  const registry = new CatalogRegistry({ warn: () => undefined })
  for (const catalog of [...coreCatalogs, ScriptMessages]) registry.register(catalog)
  const englishOf = (text: Text): string => registry.render(text, "en")
  const issueEnglish = (issue: Issue): string => englishOf(issueText(issue))
  return { englishOf, issueEnglish }
}

export type English = ReturnType<typeof englishReader>

/** Why a launch cannot start, in English: what the script that asked for it reads. */
export const needsEnglish = (
  needs: ReadonlyArray<Need>,
  fallback: Text,
  { englishOf, issueEnglish }: English,
): string => {
  if (needs.length === 0) return `Daive did not launch it: ${englishOf(fallback)}`
  const clause = (need: Need): string => {
    switch (need._tag) {
      case "Issues":
        return `it has problems (${need.issues.map(issueEnglish).join("; ")})`
      case "NotOffered":
        return need.only === undefined
          ? `it is not offered on ${need.kind}`
          : `it only runs in ${need.only.length === 1 ? "the workspace" : "the workspaces"} ${need.only.join(", ")}`
      case "Target":
        return `it needs a target of kind ${need.kind} (role ${need.role}): pass it in targets`
      case "TargetGone":
        return `a target cannot be read again (${englishOf(need.reason)})`
      case "TooMany":
        return `it takes at most ${need.max} targets for ${need.role}`
      case "Workspace":
        return "it needs a workspace, which only the person can pick: pass a target, or launch it from Daive"
      case "NoWorkspace":
        return `no workspace can hold it (${englishOf(need.reason)})`
      case "Checkout":
        return `its checkout cannot be planned (${englishOf(need.reason)})`
      case "Input":
        return need.issue === null
          ? `the input ${need.name} is missing`
          : `the input ${need.name} is wrong (${issueEnglish(need.issue)})`
      case "Reading":
        return `the input ${need.name} still waits for a read`
      case "Changed":
        return "what would run changed since it was planned"
      case "Busy":
        return `it already runs on ${need.target.label} (run ${need.run})`
    }
  }
  return `Daive cannot start it: ${needs.map(clause).join("; ")}.`
}

// --- What a script reads -------------------------------------------------------------------------

/** A plugin's store as a script sees it (`StoreInfo` of `daive:core`). */
export const storeInfoOf = (store: DeclaredStore, { englishOf }: English) => ({
  plugin: store.plugin,
  kinds: store.kinds,
  sources: store.sources.map((one) => ({ ...one, label: englishOf(one.label) })),
})

/** Why rows are not given: the bytes one call gives, and how to ask for fewer. */
export const ROWS_TOO_LARGE = `These rows are larger than the ${SCRIPT_LIMITS.rowsBytes} bytes one call gives: ask for fewer, with a smaller limit or a narrower where.`

/** Whether `rows` are within what one call gives a script. */
export const rowsFit = (rows: unknown): boolean =>
  Buffer.byteLength(JSON.stringify(rows) ?? "") <= SCRIPT_LIMITS.rowsBytes

/** The page of the run `id` in Daive. */
export const runPage = (id: string): string => `/runs/${id}`

/** A run as a script sees it (`RunInfo` of `daive:core`). */
export const runInfoOf = (run: Run, { englishOf }: English) => ({
  id: run.id,
  status: run.status,
  subject: { kind: run.subject.kind, name: run.subject.name },
  outputs: run.outputs,
  error: run.error === null ? null : englishOf(run.error),
  href: runPage(run.id),
})

/** An action as a script sees it (`ActionInfo` of `daive:core`). */
export const actionInfoOf = (launchable: Launchable, { englishOf, issueEnglish }: English) => ({
  kind: launchable.subject.kind,
  name: launchable.subject.name,
  label: englishOf(launchable.label),
  description: englishOf(launchable.description),
  inputs: launchable.inputs.map((input) => ({
    name: input.name,
    required: isRequired(input) && input.default === undefined,
  })),
  targetKinds: launchable.bindings.map((binding) => binding.kind),
  issues: launchable.issues.map(issueEnglish),
})

/** A target as a script receives it (`Target` of `daive:core`). */
export const targetOf = (snapshot: TargetSnapshot) => ({
  kind: snapshot.ref.kind,
  id: snapshot.ref.id,
  label: snapshot.label,
  title: snapshot.title,
  url: snapshot.url,
  href: snapshot.href,
  stages: snapshot.stages,
  views: snapshot.views ?? [],
  filters: snapshot.filters ?? [],
  branch: snapshot.branch,
  values: snapshot.values,
})

/** A kind of target as a script receives it (`TargetKind` of `daive:core`). */
export const kindInfoOf = (kind: TargetKindInfo, { englishOf }: English) => ({
  kind: kind.kind,
  label: englishOf(kind.label),
  views: kind.views.map((view) => ({ id: view.id, label: englishOf(view.label) })),
  filters: (kind.filters ?? []).map((filter) => ({
    id: filter.id,
    label: englishOf(filter.label),
  })),
})

/**
 * Whether what `targetOf` gives of `snapshots` holds text others wrote: a field it carries (its
 * title, its branch, a value) whose trust is not `own`. A script's code keeps no trust on what it
 * holds, so a colleague's text counts as much as a stranger's. A kind Daive does not know counts:
 * what nobody declared is not trusted.
 */
export const readsOthers = (
  kind: TargetKindInfo | undefined,
  snapshots: ReadonlyArray<TargetSnapshot>,
): boolean => {
  if (snapshots.length === 0) return false
  if (kind === undefined) return true
  return snapshots.some((snapshot) =>
    kind.fields.some((field) => {
      const value = fieldValueOf(snapshot, field.name)
      return value !== undefined && value !== null && field.trust !== "own"
    }),
  )
}

/** The most `targets.list` gives, and what it gives without a `limit`. */
export const TARGETS = { max: 500, default: 100 } as const

/** How many targets a `targets.list` asking for `limit` gets at most. */
export const targetsLimitOf = (limit: number | undefined): number =>
  limit === undefined || !Number.isFinite(limit)
    ? TARGETS.default
    : Math.max(1, Math.min(TARGETS.max, Math.round(limit)))

/** The targets of `published` a `targets.list` of `query` gives. */
export const targetsOfQuery = (
  published: ReadonlyArray<TargetSnapshot>,
  query: TargetsArgs,
): ReadonlyArray<TargetSnapshot> =>
  published
    .filter(
      (target) =>
        (query.view === undefined || (target.views ?? []).includes(query.view)) &&
        (query.filter === undefined || (target.filters ?? []).includes(query.filter)) &&
        (query.stage === undefined || target.stages.includes(query.stage)),
    )
    .slice(0, targetsLimitOf(query.limit))

/** Why a `targets.list` of `query` cannot be answered, in English; `null` when it can. */
export const targetsQueryProblem = (
  snapshot: Pick<CatalogSnapshot, "targetKinds">,
  query: TargetsArgs,
): string | null => {
  const kind = snapshot.targetKinds.find((one) => one.kind === query.kind)
  if (kind === undefined) {
    const known = snapshot.targetKinds.map((one) => one.kind).join(", ") || "none"
    return `Daive knows no kind of target ${query.kind}. Kinds: ${known}.`
  }
  if (query.view !== undefined && !kind.views.some((view) => view.id === query.view)) {
    const known = kind.views.map((view) => view.id).join(", ") || "none"
    return `${query.kind} has no view ${query.view}. Views: ${known}.`
  }
  const filters = kind.filters ?? []
  if (query.filter !== undefined && !filters.some((filter) => filter.id === query.filter)) {
    const known = filters.map((filter) => filter.id).join(", ") || "none"
    return `${query.kind} has no filter ${query.filter}. Filters: ${known}.`
  }
  return null
}

/** `<kind>:<id>` as a target of a kind Daive knows, or `null`. */
export const refOfKey = (text: string, kinds: ReadonlyArray<string>): TargetRef | null => {
  const key = parseTargetKey(text)
  return key !== null && kinds.includes(key.kind) ? key : null
}

// --- notify ---------------------------------------------------------------------------------------

/** The most a script's notice carries. */
export const NOTICE = { title: 200, body: 2_000 } as const

/** What a `notify` gives the notifications: its words cut to size, and where it leads. */
export type Notice =
  | {
      readonly _tag: "Notice"
      readonly title: string
      readonly body: string | null
      readonly level: NotifyArgs["level"]
      readonly href: string
    }
  | { readonly _tag: "Wrong"; readonly error: string }

/** The notice of `args`, sent from the run `runId`: its page unless the script names another. */
export const noticeOf = (args: NotifyArgs, runId: string): Notice => {
  const title = args.title.trim()
  if (title === "") return { _tag: "Wrong", error: "notify needs a title." }
  const href = args.href ?? runPage(runId)
  if (!isDaivePage(href) && !/^https?:\/\/\S+$/i.test(href)) {
    return {
      _tag: "Wrong",
      error: "notify's href is a page of Daive (/runs/…) or an http(s) address.",
    }
  }
  const body = (args.body ?? "").trim()
  return {
    _tag: "Notice",
    title: title.slice(0, NOTICE.title),
    body: body === "" ? null : body.slice(0, NOTICE.body),
    level: args.level,
    href,
  }
}

// --- State ----------------------------------------------------------------------------------------

/** A script's state file: its values by key. */
export const StateFile = Schema.Struct({
  version: Schema.Literal(1),
  values: Schema.Record(Schema.String, Value),
  /**
   * The keys a run that had read outside text set: reading one marks the run that reads it.
   * Absent: none.
   */
  outside: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type StateFile = typeof StateFile.Type

/** How a script's state is kept (`PluginFiles`). */
export const STATE_SPEC = {
  schema: StateFile,
  version: 1,
  empty: { version: 1, values: {} } as StateFile,
} as const

/** The file of the state of the script `name`, in the plugin's data folder. */
export const stateFileOf = (name: string): string => `state/${name}.json`

/** The longest key of a script's state. */
export const STATE_KEY_CHARACTERS = 200

/** Why `key` cannot be a key of a script's state, in English; `null` when it can. */
export const stateKeyProblem = (key: string): string | null =>
  key === "" || key.length > STATE_KEY_CHARACTERS
    ? `A state key is 1 to ${STATE_KEY_CHARACTERS} characters.`
    : null

/** `file` with `key` set (or forgotten, for `undefined`), kept as outside text or not. */
export const withStateKey = (
  file: StateFile,
  key: string,
  value: Value | undefined,
  outside: boolean,
): StateFile => {
  const values =
    value === undefined
      ? Object.fromEntries(Object.entries(file.values).filter(([one]) => one !== key))
      : { ...file.values, [key]: value }
  const others = (file.outside ?? []).filter((one) => one !== key)
  const marked = outside && value !== undefined ? [...others, key] : others
  return { version: 1, values, ...(marked.length === 0 ? {} : { outside: marked }) }
}

/** Whether `values` fit in a script's state. */
export const stateFits = (values: Readonly<Record<string, Value>>): boolean =>
  new TextEncoder().encode(JSON.stringify(values)).length <= SCRIPT_LIMITS.stateBytes

/** What a script reads when its state is full. */
export const STATE_FULL = `A script's state holds ${SCRIPT_LIMITS.stateBytes / 1024} KiB at most.`

// --- Waiting, asking ------------------------------------------------------------------------------

/** The longest one `runs.wait` holds, in seconds: ten minutes. */
export const WAIT_SECONDS_AT_MOST = 600

/** The seconds a `runs.wait` asking for `timeout` holds. */
export const waitSecondsOf = (timeout: number): number =>
  Number.isFinite(timeout) ? Math.max(1, Math.min(WAIT_SECONDS_AT_MOST, timeout)) : 1

/** The seconds an `ask` asking for `timeout` waits for Claude: 5 to 900, 120 without one. */
export const askSecondsOf = (timeout: number | undefined): number =>
  timeout === undefined || !Number.isFinite(timeout)
    ? ASK_LIMITS.defaultTimeoutSeconds
    : Math.max(ASK_LIMITS.minTimeoutSeconds, Math.min(ASK_LIMITS.maxTimeoutSeconds, timeout))

// --- Scripts launching scripts --------------------------------------------------------------------

/** Whether `subject` is the script `name`. */
export const isScript = (subject: Subject, name: string): boolean =>
  subject.kind === SCRIPT_KIND && subject.name === name

/**
 * Why a run of the script `name` whose parents are `ancestors` (the nearest first) may not start:
 * `itself`, one of its parents, however far up, is a run of the same script (A launching A, or A
 * launching B launching A); `tooDeep`, scripts launched one another past `SCRIPT_LIMITS.maxDepth`,
 * this one counted. `null` when it may.
 */
export const chainProblem = (
  name: string,
  ancestors: ReadonlyArray<Subject>,
): "itself" | "tooDeep" | null => {
  if (ancestors.some((one) => isScript(one, name))) return "itself"
  const scripts = ancestors.filter((one) => one.kind === SCRIPT_KIND).length + 1
  return scripts > SCRIPT_LIMITS.maxDepth ? "tooDeep" : null
}

/** How far up a run's parents are read: past it, the chain counts as too deep. */
export const ANCESTORS_READ = 32
