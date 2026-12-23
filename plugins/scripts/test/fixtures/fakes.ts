import {
  type CatalogSnapshot,
  type LabelledRef,
  type LaunchRefused,
  literal,
  ME_GRANT,
  NewNotification,
  Notification,
  type OperationPreview,
  Refused,
  type Run,
  type SessionStatus,
  type SessionSummary,
  type TargetKindInfo,
  type TargetSnapshot,
  type Text,
} from "@daive/sdk/contracts"
import {
  type Called,
  type CallRequest,
  Catalog,
  type ChildLaunch,
  type ConfirmRequest,
  type EventRecord,
  type FileSpec,
  type JsonFile,
  Notifications,
  type OperationCancelled,
  type OperationFailed,
  PluginFiles,
  Redactor,
  type RunBehind,
  type RunScope,
  type RunSessionSpec,
  Runs,
  Sessions,
} from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"

/** A value the vault holds in these tests: the redactor below scrubs it. */
export const SECRET = "vault-value-4f9a2c71"

/** A redactor that knows `SECRET`, as the core's knows every value of the vault. */
export const fakeRedactor = Redactor.of({
  scrub: (text) => Effect.succeed(text.replaceAll(SECRET, "•••")),
})

/** The key of a sentence, or its literal. */
export const keyOf = (text: Text): string => ("key" in text ? text.key : text.literal)

/** The sessions Daive holds, as `all` gives them when read: only the list is read here. */
export const fakeSessions = (all: () => ReadonlyArray<SessionSummary> = () => []) =>
  Layer.mock(Sessions, { list: Effect.sync(all) })

/** A conversation of the scripts' Author on my script `name`, in `status`. */
export const authorOf = (name: string, status: SessionStatus): SessionSummary =>
  ({
    id: `author-${name}`,
    status,
    origin: { plugin: "scripts", kind: "author", label: name },
  }) as unknown as SessionSummary

/** A run of the script `name`, `running`, launched by me on the workspace `api`. */
export const runOf = (name: string, patch: Partial<Run> = {}): Run => ({
  id: "run-1",
  subject: { kind: "script", name },
  digest: "digest",
  label: literal(name),
  targets: {},
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/w/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  base: null,
  changed: null,
  sessions: [],
  status: "running",
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: 0,
  startedAt: 0,
  endedAt: null,
  updatedAt: 0,
  // Mine; a step (a `parent` given) carries no gesture of mine.
  grant: { ...ME_GRANT, gesture: (patch.parent ?? null) === null },
  request: {
    subject: { kind: "script", name },
    targets: {},
    inputs: {},
    workspace: null,
    seen: "",
  },
  inputs: [],
  outputs: {},
  outputForm: null,
  declared: null,
  fromParent: null,
  page: null,
  checks: null,
  ...patch,
})

/** What a scope was asked, in order. */
export type ScopeCall =
  | { readonly _tag: "open"; readonly spec: RunSessionSpec }
  | { readonly _tag: "output"; readonly name: string; readonly value: unknown }
  | { readonly _tag: "log"; readonly line: string }
  | { readonly _tag: "record"; readonly event: EventRecord }
  | { readonly _tag: "record"; readonly event: EventRecord }
  | { readonly _tag: "call"; readonly request: CallRequest }
  | { readonly _tag: "confirm"; readonly request: ConfirmRequest }
  | { readonly _tag: "markOutside" }
  | { readonly _tag: "launch"; readonly child: ChildLaunch }
  | { readonly _tag: "store"; readonly read: string; readonly args: ReadonlyArray<unknown> }

/** How a recording scope answers what the code under test asks of it. */
export interface ScopeAnswers {
  readonly behind?: RunBehind
  /** My answers to the confirm cards, in order; "deny" once they ran out. */
  readonly confirms?: ReadonlyArray<"allow" | "deny" | (() => "allow" | "deny")>
  readonly call?: (
    request: CallRequest,
  ) => Effect.Effect<Called, OperationFailed | OperationCancelled>
  readonly launch?: (child: ChildLaunch) => Effect.Effect<Run, LaunchRefused>
  readonly follow?: (id: string) => Stream.Stream<Run>
  readonly record?: RunScope["record"]
  readonly openSession?: RunScope["openSession"]
  readonly stores?: Partial<RunScope["stores"]>
}

/** A scope that records what is asked of it, for the run `run`. */
export const recordingScope = (run: Run, answers: ScopeAnswers = {}) => {
  const calls: Array<ScopeCall> = []
  let confirmed = 0
  const unused = (what: string) => Effect.die(new Error(`${what} is not used here`))
  const scope: RunScope = {
    run,
    behind: answers.behind ?? "me",
    inputs: run.inputs,
    cwd: run.placement.path,
    openSession: (spec) => {
      calls.push({ _tag: "open", spec })
      return answers.openSession?.(spec) ?? unused("openSession")
    },
    output: (name, value) => Effect.sync(() => void calls.push({ _tag: "output", name, value })),
    result: () => Effect.void,
    waitForReply: () => Effect.void,
    wait: () => Effect.void,
    unwait: () => Effect.void,
    sleepUntil: () => Effect.die(new Error("unused sleepUntil")),
    ask: () => Effect.die(new Error("unused ask")),
    addUsage: () => Effect.void,
    limitReached: () => Effect.void,
    now: () => Effect.void,
    log: (line) => Effect.sync(() => void calls.push({ _tag: "log", line })),
    produced: () => Effect.void,
    page: () => Effect.void,
    call: (request) => {
      calls.push({ _tag: "call", request })
      return answers.call?.(request) ?? unused("call")
    },
    record: (event) => {
      calls.push({ _tag: "record", event })
      return answers.record?.(event) ?? Effect.succeed({ event: "event", duplicate: false })
    },
    fetch: () => unused("fetch"),
    stores: {
      get: (kind, id) => {
        calls.push({ _tag: "store", read: "get", args: [kind, id] })
        return answers.stores?.get?.(kind, id) ?? unused("stores.get")
      },
      rows: (query) => {
        calls.push({ _tag: "store", read: "rows", args: [query] })
        return answers.stores?.rows?.(query) ?? unused("stores.rows")
      },
      count: (query) => {
        calls.push({ _tag: "store", read: "count", args: [query] })
        return answers.stores?.count?.(query) ?? unused("stores.count")
      },
      refresh: (source) => {
        calls.push({ _tag: "store", read: "refresh", args: [source] })
        return answers.stores?.refresh?.(source) ?? unused("stores.refresh")
      },
      refreshRow: () => unused("stores.refreshRow"),
    },
    confirm: (request) =>
      Effect.sync(() => {
        calls.push({ _tag: "confirm", request })
        const answer = answers.confirms?.[confirmed] ?? "deny"
        confirmed += 1
        return typeof answer === "function" ? answer() : answer
      }),
    markOutside: Effect.sync(() => void calls.push({ _tag: "markOutside" })),
    check: () => Effect.die(new Error("unused check")),
    children: {
      launch: (child) => {
        calls.push({ _tag: "launch", child })
        return answers.launch?.(child) ?? unused("children.launch")
      },
      follow: (id) => answers.follow?.(id) ?? Stream.empty,
      stop: () => Effect.void,
      resume: () => Effect.void,
      log: () => Effect.succeed(""),
    },
    steps: {
      all: Effect.succeed(new Map()),
      put: () => unused("steps.put"),
      values: () => unused("steps.values"),
      read: () => Effect.succeed({}),
      of: () => Effect.succeed(new Map()),
      valuesOf: () => Effect.succeed({}),
    },
  }
  const of = <T extends ScopeCall["_tag"]>(tag: T) =>
    calls.filter((call): call is Extract<ScopeCall, { readonly _tag: T }> => call._tag === tag)
  return { scope, calls, of }
}

/** The plugin's files, in memory: what each holds by name, and how many times each was written. */
export const memoryFiles = (seed: Readonly<Record<string, unknown>> = {}) => {
  const held = new Map<string, unknown>(Object.entries(seed))
  const writes = new Map<string, number>()
  const service = PluginFiles.of({
    file: <A, I>(name: string, spec: FileSpec<A, I>) =>
      Effect.sync((): JsonFile<A> => {
        const read = Effect.sync(() => (held.has(name) ? (held.get(name) as A) : spec.empty))
        const write = (value: A) =>
          Effect.sync(() => {
            held.set(name, value)
            writes.set(name, (writes.get(name) ?? 0) + 1)
          })
        return {
          path: `/data/${name}`,
          read,
          write,
          update: (f) =>
            Effect.gen(function* () {
              const next = f(yield* read)
              yield* write(next)
              return next
            }),
        }
      }),
    remove: (name) => Effect.sync(() => void held.delete(name)),
  })
  return { service, held, writes }
}

/** Notifications that keep what they were given, with the kind their notice names. */
export const recordingNotifications = () => {
  const sent: Array<NewNotification> = []
  const service = Notifications.of({
    notify: (about, notification) =>
      Effect.sync(() => {
        const { id: _row, ...rest } = notification
        const kind = about._tag === "NoticeRef" ? about.kind : (about.notice ?? about.name)
        const added = new NewNotification({ ...rest, kind })
        sent.push(added)
        return new Notification({
          id: `n-${sent.length}`,
          at: 0,
          source: "scripts",
          kind: added.kind,
          level: added.level ?? "info",
          title: added.title,
          body: added.body ?? null,
          href: added.href ?? null,
          key: added.key ?? null,
          readAt: null,
        })
      }),
  })
  return { service, sent }
}

/** The runs Daive keeps, in these tests: those given, by id. */
export const fakeRuns = (kept: ReadonlyArray<Run>) =>
  Runs.of({
    get: (id) => {
      const run = kept.find((one) => one.id === id)
      return run === undefined
        ? Effect.fail(new Refused({ message: literal("No such run.") }))
        : Effect.succeed(run)
    },
    list: () => Effect.succeed([]),
    changes: Stream.empty,
    log: () => Effect.succeed(""),
    resume: () => Effect.fail(new Refused({ message: literal("not used") })),
  })

/** A target of a kind, as the catalog snapshots it. */
export const snapshotOf = (
  ref: LabelledRef,
  values: TargetSnapshot["values"] = {},
  patch: Partial<TargetSnapshot> = {},
): TargetSnapshot => ({
  ref: { kind: ref.kind, id: ref.id },
  label: ref.label,
  title: `Title of ${ref.label}`,
  url: null,
  href: null,
  stages: [],
  name: ref.label,
  branch: null,
  values,
  workspace: { _tag: "Nowhere", reason: literal("nowhere") },
  readAt: 0,
  ...patch,
})

/** A kind of target with the fields `fields`, each with its trust. */
export const kindOf = (
  kind: string,
  fields: Readonly<Record<string, "own" | "team" | "outside">> = {},
  patch: Partial<TargetKindInfo> = {},
): TargetKindInfo => ({
  kind,
  plugin: kind.split(".")[0] ?? "",
  label: literal(kind),
  plural: literal(`${kind}s`),
  fields: Object.entries(fields).map(([name, trust]) => ({
    name,
    type: "text" as const,
    label: literal(name),
    description: name,
    trust,
    lazy: false,
    builtin: false,
  })),
  stages: [],
  hasBranch: false,
  parses: true,
  events: [],
  views: [],
  ...patch,
})

/** A catalog that knows `snapshot` and the targets `targets`, each named by its label. */
export const fakeCatalog = (
  snapshot: Partial<CatalogSnapshot> = {},
  targets: ReadonlyArray<TargetSnapshot> = [],
) => {
  const whole: CatalogSnapshot = {
    targetKinds: [],
    actionKinds: [],
    operations: [],
    functions: [],
    stores: [],
    tools: [],
    launchables: [],
    unlisted: [],
    schemas: [],
    variables: [],
    ...snapshot,
  }
  return Catalog.of({
    registerTargetKind: () => Effect.void,
    registerActionKind: () => Effect.void,
    registerOperation: () => Effect.void,
    registerFunction: () => Effect.void,
    publish: () => Effect.void,
    snapshot: () => Effect.die("not used"),
    targets: (kind) => Effect.succeed(targets.filter((one) => one.ref.kind === kind)),
    resolve: () => Effect.die("not used"),
    parse: (text) =>
      Effect.succeed(
        targets
          .filter((one) => one.label === text)
          .map(({ ref, label, title, url, href, stages }) => ({
            ref,
            label,
            title,
            url,
            href,
            stages,
          })),
      ),
    links: () => Effect.succeed([]),
    linkedOf: () => Stream.make(new Map()),
    changes: Stream.make(whole),
    readField: () => Effect.die("not used"),
  })
}

/** The preview of a write, as an operation would give it. */
export const previewOf = (operation: string, text: string): OperationPreview => ({
  operation,
  label: literal(operation),
  target: null,
  text,
  facts: [],
})
