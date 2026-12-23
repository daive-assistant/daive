import { SecretRefused, type Text, type Value } from "@daive/sdk/contracts"
import {
  Catalog,
  type Connection,
  OperationFailed,
  type OperationSpec,
  PluginSettings,
  RemoteError,
  type SecretHandle,
} from "@daive/sdk/server"
import { Effect, SubscriptionRef } from "effect"
import { FetchHttpClient } from "effect/http"
import { NotionMessages as M } from "../../src/messages.ts"
import { unansweredNext } from "../../src/sandbox/cues.ts"
import type { Unanswered } from "../../src/sandbox/state.ts"
import { ANA, BOB, FAKE_TOKEN, ME, seededFollows, taskId } from "../../src/sandbox/world.ts"
import { makeNotionApi, type NotionConnection } from "../../src/server/adapters/rest.ts"
import type { Drifts } from "../../src/server/application/drift.ts"
import {
  type DatabaseFollow,
  type Follows,
  isDatabase,
} from "../../src/server/application/follows.ts"
import { registerOperations } from "../../src/server/application/operations.ts"
import type { Pages } from "../../src/server/application/pages.ts"
import type { Shown } from "../../src/server/application/shown.ts"
import type { HeldPage, Sources } from "../../src/server/application/sources.ts"
import { makeWriter } from "../../src/server/application/writer.ts"
import type { OwnWrite } from "../../src/server/domain/drift.ts"
import { pageOf } from "../../src/server/domain/rows.ts"
import { type Follow, type Person, parsePage } from "../../src/shared/index.ts"
import { fakeNotion } from "../fakeNotion.ts"

/**
 * The writer and the operations over the real adapter and the fake Notion, their other parts made
 * by hand: what is followed, shown and allowed is the test's to move, between a card and its write
 * included.
 */

export const TASK = taskId(31)

const token: SecretHandle = { _tag: "SecretHandle", name: "token", placeholder: FAKE_TOKEN }

export const writing = Effect.gen(function* () {
  const fake = yield* fakeNotion
  const real = yield* makeNotionApi
  const notion: NotionConnection = { url: fake.url, token }
  const state = {
    allowWrites: true,
    connected: true,
    shown: new Set([TASK, taskId(33), taskId(34), taskId(36)]),
    follows: seededFollows(null) as ReadonlyArray<Follow>,
    people: [ME, ANA, BOB] as ReadonlyArray<Person>,
    /** The pages only opened: rows of a followed database that its view leaves out. */
    outOfView: new Set<string>(),
    /** What happens while the text of a page is read. */
    reading: Effect.void as Effect.Effect<void>,
    /** What happens just before a write leaves. */
    before: Effect.void as Effect.Effect<void>,
    /** What the vault, or the network, says of a write in place of sending it. */
    fails: null as RemoteError | null,
    /** How many writes left Daive, answered or not. */
    sent: 0,
    wrote: [] as Array<readonly [string, OwnWrite]>,
  }
  const api: typeof real = {
    ...real,
    markdown: (...asked) =>
      Effect.tap(real.markdown(...asked), () => Effect.suspend(() => state.reading)),
    write: (c, request) =>
      Effect.suspend(() => {
        if (state.fails !== null) return Effect.fail(state.fails)
        state.sent += 1
        return real.write(c, request)
      }),
  }
  const connection = {
    optional: Effect.sync(() => (state.connected ? notion : null)),
    failedOf: () => ({ message: M.text("write.failed") }),
  } as unknown as Connection<NotionConnection>
  const settings = {
    read: () => Effect.sync(() => ({ url: fake.url, allowWrites: state.allowWrites })),
  } as unknown as PluginSettings["Service"]

  const followOf = (source: string | null) =>
    state.follows.find((one) => isDatabase(one) && one.what.source === source) ?? null
  const follows = {
    all: () => state.follows,
    byId: (id: string) => state.follows.find((one) => one.id === id) ?? null,
    notes: () =>
      state.follows.find((one): one is DatabaseFollow => isDatabase(one) && one.what.notes) ?? null,
  } as unknown as Follows
  const shown = {
    has: (id: string) => state.shown.has(id),
    find: (text: string) => parsePage(text) ?? (text === "TASK-31" ? TASK : null),
  } as unknown as Shown
  const held = (id: string): Effect.Effect<HeldPage | null> =>
    Effect.gen(function* () {
      const row = yield* real.page(notion, id)
      const follow = followOf(row.source)
      const use = follow !== null && isDatabase(follow) ? follow.what.use : undefined
      return {
        page: pageOf(row, use),
        follow: state.outOfView.has(id) ? null : follow,
        database: null,
        locked: row.locked,
      }
    }).pipe(Effect.orElseSucceed(() => null))
  const sources = {
    account: () => ({ user: ME, workspace: { id: "w", name: "Acme" } }),
    held,
    database: () => Effect.succeed(null),
    people: Effect.sync(() => state.people),
    read: () => Effect.void,
    changed: () => Effect.void,
    writing: <A, E, R>(_id: string, write: Effect.Effect<A, E, R>) =>
      Effect.andThen(
        Effect.suspend(() => state.before),
        write,
      ),
  } as unknown as Sources
  const drifts = {
    wrote: (id: string, write: OwnWrite) => Effect.sync(() => void state.wrote.push([id, write])),
  } as unknown as Drifts
  const pages = {
    read: (id: string) =>
      Effect.gen(function* () {
        const { markdown } = yield* real.markdown(notion, id)
        const comments = yield* real.comments(notion, id)
        return { held: yield* held(id), fromCopy: false, text: { markdown, comments } }
      }),
  } as unknown as Pages

  const writer = yield* makeWriter({ api, connection, follows, shown, sources, drifts }).pipe(
    Effect.provideService(PluginSettings, settings),
  )
  const operations = new Map<string, OperationSpec<HeldPage | null>>()
  const functions: Array<unknown> = []
  yield* registerOperations({ follows, shown, sources, pages, writer }).pipe(
    Effect.provideService(Catalog, {
      registerOperation: (spec: OperationSpec<HeldPage | null>) =>
        Effect.sync(() => void operations.set(spec.id, spec)),
      registerFunction: (spec: unknown) => Effect.sync(() => void functions.push(spec)),
      resolve: ({ id }: { readonly id: string }) =>
        Effect.succeed({ url: `https://gitlab.example.com/${id}` }),
    } as unknown as Catalog["Service"]),
  )

  // As the copy holds a page: whatever Notion answers since.
  const copy = new Map<string, HeldPage | null>()
  const entityOf = (id: string) =>
    Effect.gen(function* () {
      const now = copy.get(id) ?? (yield* held(id))
      copy.set(id, now)
      return now
    })
  const call = (id: string, page: string | null, input: Readonly<Record<string, Value>>) =>
    Effect.gen(function* () {
      const spec = operations.get(id)
      if (spec?.confirm === undefined) return yield* Effect.die(`no write ${id}`)
      const entity = page === null ? null : yield* entityOf(page)
      return { preview: spec.confirm.preview(entity, input), run: spec.run(entity, input) }
    })
  return {
    fake,
    state,
    follows,
    writer,
    operations,
    functions,
    /** The card of a write. */
    card: (id: string, page: string | null, input: Readonly<Record<string, Value>>) =>
      Effect.flatMap(call(id, page, input), ({ preview }) => preview),
    /** The write itself, as it leaves once I said yes. */
    run: (id: string, page: string | null, input: Readonly<Record<string, Value>>) =>
      Effect.flatMap(call(id, page, input), ({ run }) => run),
    /** What does not answer the next write. */
    unanswered: (as: Unanswered) => fake.change((held) => unansweredNext(held, as)),
    page: (id: string) =>
      Effect.map(SubscriptionRef.get(fake.world), ({ pages }) => {
        const one = pages.find((page) => page.id === id)
        if (one === undefined) throw new Error(`no page ${id}`)
        return one
      }),
    /** The kinds of the writes Notion kept. */
    kept: () => fake.writes.map(({ kind }) => kind),
  }
}).pipe(Effect.provide(FetchHttpClient.layer))

export const refusedAs = (reason: RemoteError["reason"], status: number | null = null) =>
  new RemoteError({ reason, status, code: null })

/** The vault's no to a request; `left`: it was cut once the request was on its way. */
export const refusedByVault = (left: boolean) =>
  new RemoteError({
    reason: "secret",
    status: null,
    code: null,
    refusal: new SecretRefused(left ? { code: "network", left } : { code: "locked" }),
  })

/** The key of a message, without the plugin's name. */
export const keyOf = (text: Text): string =>
  "key" in text ? text.key.replace(/^notion\./, "") : `literal:${text.literal}`

/** Why a write was refused, by its key. */
export const refusalOf = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), (failed) => {
    if (typeof failed === "object" && failed !== null && "message" in failed) {
      return {
        key: keyOf(failed.message as Text),
        reason: failed instanceof OperationFailed ? failed.reason : "",
      }
    }
    throw new Error("not a refusal")
  })
