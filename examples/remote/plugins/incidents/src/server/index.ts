import {
  type Applied,
  defineServerPlugin,
  Journal,
  makeConnection,
  makeRemoteClient,
  Notifications,
  PluginSettings,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { Effect, Layer, Option, Schema, Stream } from "effect"
import { IncidentsMessages as M } from "../messages.ts"
import { Incident, Incidents, IncidentsRpcs, OPEN_KEY } from "../shared/plugin.ts"

/** Where the status page answers and with what token, or `null` while one is missing. */
const read = Effect.gen(function* () {
  const settings = yield* PluginSettings
  const { url } = yield* settings.read(Incidents.settings)
  const token = yield* settings.secret(Incidents.settings.token)
  return url === null || token === null ? null : { url: url.replace(/\/+$/, ""), token }
})
type Conn = NonNullable<Effect.Success<typeof read>>

const decode = Schema.decodeUnknownOption(Incident)
const { opened, resolved } = Incidents.events.incident

/** Records what a read changed and tells me: never on a first read, never words written outside. */
const makeTell = Effect.gen(function* () {
  const journal = yield* Journal
  const notifications = yield* Notifications
  return (applied: Applied<unknown>) =>
    Effect.gen(function* () {
      if (applied.first) return
      const changes = applied.kinds.incident
      for (const row of changes?.added ?? []) {
        const incident = Option.getOrUndefined(decode(row.data))
        if (incident === undefined) continue
        const { id, impact, startedAt } = incident
        const key = `${id}:opened:${startedAt}`
        if (!(yield* journal.append(opened, { id, data: { impact }, key }))) continue
        const title = M.text("notice.opened.title", { impact })
        yield* notifications.notify(opened, { id, title, key: id }).pipe(Effect.ignore)
      }
      for (const { row } of changes?.gone ?? []) {
        const id = String(row.id)
        if (!(yield* journal.append(resolved, { id, data: {}, key: `${id}:resolved` }))) continue
        const title = M.text("notice.resolved")
        yield* notifications.notify(resolved, { id, title, key: id }).pipe(Effect.ignore)
      }
    })
})

const Live = Layer.unwrap(
  Effect.gen(function* () {
    // Retries, a service that asks to wait, the cadence and the cache are the core's.
    const client = yield* makeRemoteClient<Conn>({
      root: (c) => `${c.url}/api`,
      auth: { bearer: (c) => c.token },
    })
    const connection = yield* makeConnection({
      service: "The status page",
      read,
      where: (c) => new URL(c.url).host,
      probe: (c) =>
        client
          .get(c, "/me", Schema.Struct({ name: Schema.String }))
          .pipe(Effect.map((me) => ({ user: me.name, facts: [], readOnly: true }))),
    })
    const store = yield* Store
    const source = yield* store.source<{ readonly url: string }>("open", {
      read: () =>
        Effect.gen(function* () {
          const c = yield* connection.current.pipe(
            Effect.mapError(({ message }) => new SourceFailed({ message, transport: false })),
          )
          const page = yield* client
            .pages(c, "/incidents", Schema.Array(Incident), { status: "open" })
            .pipe(Effect.mapError(connection.sourceFailedOf))
          return { full: true, rows: { incident: page.items.map((i) => ({ id: i.id, data: i })) } }
        }),
      applied: yield* makeTell,
    })

    const follow = Effect.gen(function* () {
      const c = yield* connection.optional
      if (c === null) return yield* source.close(OPEN_KEY)
      const { pollEverySeconds } = yield* (yield* PluginSettings).read(Incidents.settings)
      yield* source.open(OPEN_KEY, { url: c.url }, { everyMs: pollEverySeconds * 1000 })
    })
    yield* follow
    yield* connection.changes.pipe(
      Stream.runForEach(() => Effect.andThen(follow, source.refresh(OPEN_KEY))),
      Effect.forkScoped,
    )

    const where = { kind: "incident", source: { name: "open", key: OPEN_KEY } }
    const incidents = Stream.map(store.watch(where), (rows) =>
      rows.flatMap((row) => Option.toArray(decode(row.data))),
    )
    return IncidentsRpcs.toLayer(Effect.succeed({ WatchIncidents: () => incidents }))
  }),
)

export default defineServerPlugin(Incidents, { layer: Live })
