/**
 * The bench of redraws: a session's page or conversation mounted in a registry of atoms of its
 * own, on a fake `DaiveClient` whose `Watch…` streams are `PubSub`s the test publishes on, and
 * which counts its subscriptions; each root (or row) under a `React.Profiler` that counts its
 * renders. For the tests (happy-dom) alone: the app never imports it.
 */
import {
  coreCatalogs,
  type RunningCommand,
  type Session,
  type SessionDraft,
  type SessionEntry,
  type SessionTasksChange,
  type SessionTaskThread,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, DaiveClient, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, PubSub, Stream } from "effect"
import { act, Profiler, type ReactNode, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { CatalogWebMessages } from "../catalog/index.ts"
import { RunsWebMessages } from "../runs/index.ts"
import { WorkspacesWebMessages } from "../workspaces/index.ts"
import { SessionsWebMessages } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** The catalogs of what a session's page draws: the SDK's, this feature's and those it shows. */
const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  SessionsWebMessages,
  RunsWebMessages,
  CatalogWebMessages,
  WorkspacesWebMessages,
]) {
  catalogs.register(catalog)
}

/** One `Watch…` stream of the fake server: what a new subscription gets first, then each value. */
interface Watched {
  /** What the server replays on a subscription, one value after the other. */
  current: ReadonlyArray<unknown>
  readonly pubsub: PubSub.PubSub<unknown>
}

/** The fake server behind `DaiveClient`: its streams, what the test publishes, what was asked. */
export interface FakeDaive {
  /** `[DaiveClient.runtime.layer, …]`, for `RegistryProvider`'s `initialValues`. */
  readonly initialValues: ReadonlyArray<readonly [never, unknown]>
  /** The sessions Daive holds now (`WatchSessions`): replayed whole, as the server does. */
  readonly setSessions: (sessions: ReadonlyArray<Session>) => Promise<void>
  /** The entries of the session `id` so far (`WatchSession`), and those that arrive. */
  readonly addEntries: (id: string, entries: ReadonlyArray<SessionEntry>) => Promise<void>
  /** The block Claude is writing in the session `id` (`WatchSessionDraft`). */
  readonly setDraft: (id: string, draft: SessionDraft | null) => Promise<void>
  /** The command I run in the session `id`, with what it printed (`WatchSessionCommand`). */
  readonly setCommand: (id: string, command: RunningCommand | null) => Promise<void>
  /** A change of the tasks of the session `id` and what Claude waits on (`WatchSessionTasks`). */
  readonly changeTasks: (id: string, change: SessionTasksChange) => Promise<void>
  /** A change of the thread of the subagent `task` of the session `id` (`WatchSessionTask`). */
  readonly changeTaskThread: (id: string, task: string, change: SessionTaskThread) => Promise<void>
  /** A value of the stream `tag` whose payload names no `id` (`WatchWork`). */
  readonly emit: (tag: string, value: unknown) => Promise<void>
  /** How many times the stream `tag` (with that payload's `id`, if given) was subscribed. */
  readonly subscriptions: (tag: string, id?: string) => number
  /** A new subscription of the stream `tag` (key as `subscriptions`) fails with `error`; `null`: it no longer does. */
  readonly failing: (tag: string, error: unknown) => void
  /** What a call `tag` that is not a stream answers, from its payload; never answered without. */
  readonly answer: (tag: string, answer: (payload: unknown) => unknown) => void
  /** The payloads of the calls `tag` that are not streams, in the order they were made. */
  readonly calls: (tag: string) => ReadonlyArray<unknown>
}

/** Lets what was published reach the atoms, and React draw it. */
export const settle = () =>
  act(async () => {
    for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 0))
  })

export const makeFakeDaive = (): FakeDaive => {
  const streams = new Map<string, Watched>()
  const counts = new Map<string, number>()
  const answers = new Map<string, (payload: unknown) => unknown>()
  const made = new Map<string, Array<unknown>>()
  const failures = new Map<string, unknown>()
  const keyOf = (tag: string, payload: unknown) => {
    const field = (name: string) =>
      typeof payload === "object" && payload !== null && name in payload
        ? String((payload as Readonly<Record<string, unknown>>)[name])
        : ""
    const id = field("id")
    const task = field("task")
    const key = id === "" ? tag : `${tag}:${id}`
    return task === "" ? key : `${key}/${task}`
  }
  const watched = (key: string): Watched => {
    let found = streams.get(key)
    if (found === undefined) {
      found = { current: [], pubsub: Effect.runSync(PubSub.unbounded<unknown>()) }
      streams.set(key, found)
    }
    return found
  }
  const client = (tag: string, payload: unknown) => {
    if (!tag.startsWith("Watch")) {
      return Effect.suspend(() => {
        made.set(tag, [...(made.get(tag) ?? []), payload])
        const answer = answers.get(tag)
        return answer === undefined ? Effect.never : Effect.sync(() => answer(payload))
      })
    }
    const key = keyOf(tag, payload)
    return Stream.suspend(() => {
      counts.set(key, (counts.get(key) ?? 0) + 1)
      if (failures.has(key)) return Stream.fail(failures.get(key))
      const stream = watched(key)
      return Stream.concat(Stream.fromIterable(stream.current), Stream.fromPubSub(stream.pubsub))
    })
  }
  const publish = async (key: string, values: ReadonlyArray<unknown>, replay: boolean) => {
    const stream = watched(key)
    stream.current = replay ? values.slice(-1) : [...stream.current, ...values]
    await act(async () => {
      Effect.runSync(PubSub.publishAll(stream.pubsub, values))
    })
    await settle()
  }
  return {
    initialValues: [
      [
        DaiveClient.runtime.layer as never,
        Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
      ],
    ],
    setSessions: (sessions) => publish("WatchSessions", [sessions], true),
    addEntries: (id, entries) => publish(`WatchSession:${id}`, entries, false),
    setDraft: (id, draft) => publish(`WatchSessionDraft:${id}`, [draft], true),
    setCommand: (id, command) => publish(`WatchSessionCommand:${id}`, [command], true),
    changeTasks: (id, change) => publish(`WatchSessionTasks:${id}`, [change], false),
    changeTaskThread: (id, task, change) =>
      publish(`WatchSessionTask:${id}/${task}`, [change], false),
    emit: (tag, value) => publish(tag, [value], false),
    subscriptions: (tag, id) => counts.get(id === undefined ? tag : `${tag}:${id}`) ?? 0,
    failing: (tag, error) => {
      if (error === null) failures.delete(tag)
      else failures.set(tag, error)
    },
    answer: (tag, answer) => {
      answers.set(tag, answer)
    },
    calls: (tag) => made.get(tag) ?? [],
  }
}

/** The host a page needs from the app, doing nothing: its components draw nothing. */
export const quietHost: AppHost = {
  ActionsMenu: () => null,
  NextStepButton: () => null,
  TargetChip: () => null,
  WhatRanHere: () => null,
  ActivityBadge: () => null,
  TargetLinks: () => null,
  RecentRuns: () => null,
  launch: () => undefined,
  LaunchButton: () => null,
  launchNow: async () => ({ _tag: "NotLaunched" }),
  SessionLink: () => null,
  SessionConversation: () => null,
  SessionTile: () => null,
  SessionRequest: () => null,
  SessionGlimpse: () => null,
  RunTile: () => null,
  RunWaits: () => null,
  SessionClash: () => null,
  CloseSessionDialog: () => null,
  toast: () => undefined,
  registerShortcut: () => () => undefined,
  composer: { insert: () => false, focus: () => false, current: () => null },
}

/** How many times each counted part was drawn, by its name. */
export type Renders = Map<string, number>

/** Counts the renders of `children` under `name` in `renders`: any part of it drawn counts. */
export const Counted = ({
  name,
  renders,
  children,
}: {
  readonly name: string
  readonly renders: Renders
  readonly children: ReactNode
}) => (
  <Profiler id={name} onRender={() => renders.set(name, (renders.get(name) ?? 0) + 1)}>
    {children}
  </Profiler>
)

export interface Mounted {
  readonly container: HTMLElement
  /** Shows `ui` instead, in the same registry: `null` shows nothing (I went to another page). */
  readonly show: (ui: ReactNode) => Promise<void>
}

const roots = new Set<Root>()

/** What the stage shows, set from outside. */
const Stage = ({
  first,
  onSet,
}: {
  readonly first: ReactNode
  readonly onSet: (set: (ui: ReactNode) => void) => void
}) => {
  const [shown, setShown] = useState<ReactNode>(first)
  onSet((ui) => setShown(() => ui))
  return shown
}

/**
 * Mounts `ui` on `fake`, in a registry of its own kept for the whole mount, with the app's
 * catalogs and a host that does nothing.
 */
export const mountOn = async (fake: FakeDaive, ui: ReactNode): Promise<Mounted> => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  let set: (ui: ReactNode) => void = () => undefined
  await act(async () =>
    root.render(
      <RegistryProvider initialValues={fake.initialValues as never}>
        <I18nProvider language="en" registry={catalogs}>
          <HostContext value={quietHost}>
            <Stage
              first={ui}
              onSet={(next) => {
                set = next
              }}
            />
          </HostContext>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return {
    container,
    show: async (next) => {
      await act(async () => set(next))
      await settle()
    },
  }
}

/** Unmounts what is left, and empties the body. */
export const cleanup = async (): Promise<void> => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
}
