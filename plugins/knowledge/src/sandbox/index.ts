import {
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  FakeWrites,
  SandboxControl,
} from "@daive/sdk/sandbox"
import { Clock, Effect, FileSystem, Layer, Path, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { KnowledgeMessages as M } from "../messages.ts"
import { KnowledgePlugin } from "../shared/index.ts"
import { CONVERSATIONS, KEEPER, KEEPER_ACTION, KEEPS } from "./conversations.ts"
import { answer, embed, FakeNeo4j, MODEL, PASSWORD } from "./fake.ts"
import { batchFiles, EMPTY_WORLD, ONTOLOGY, readyWorld, waitingFiles } from "./world.ts"

/** The fake Neo4j, empty at first, kept by the sandbox across its restarts. */
const world = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref("neo4j", FakeNeo4j, () => EMPTY_WORLD)
})

/** One server for both: Neo4j's Query API, and the two routes of Ollama the plugin asks. */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    const writes = yield* FakeWrites
    const jsonOf = Effect.orElseSucceed(() => null)
    return Layer.mergeAll(
      HttpRouter.add("POST", "/db/:database/query/v2", (request) =>
        Effect.gen(function* () {
          const { database = "" } = yield* HttpRouter.params
          const body = yield* request.json.pipe(jsonOf)
          const said = yield* SubscriptionRef.modify(held, (current) => {
            const found = answer(current, {
              authorization: request.headers.authorization ?? null,
              database,
              body,
            })
            return [found, found.world]
          })
          if (said.wrote !== null) {
            yield* writes.record({ kind: said.wrote.statement, body: said.wrote.parameters })
          }
          return said.body === null
            ? HttpServerResponse.text("The database is stopped", { status: said.status })
            : HttpServerResponse.jsonUnsafe(said.body, { status: said.status })
        }),
      ),
      HttpRouter.add("POST", "/api/embed", (request) =>
        Effect.map(request.json.pipe(jsonOf), (sent) => {
          const { status, body } = embed(sent)
          return HttpServerResponse.jsonUnsafe(body, { status })
        }),
      ),
      HttpRouter.add(
        "GET",
        "/api/tags",
        HttpServerResponse.jsonUnsafe({ models: [{ name: `${MODEL}:latest` }] }),
      ),
    )
  }),
)

const setDown = (down: boolean) =>
  Effect.flatMap(world, (held) => SubscriptionRef.update(held, (now) => ({ ...now, down })))

const ROUTES = ["/*"]

/**
 * Knowledge in the sandbox: a fake Neo4j and a fake model on 127.0.0.1. `ready` gives a base that
 * was lived in (services, decisions, pitfalls, the issues of Linear's sandbox they are about), its
 * ontology, what waits for me and for the agent, the agent « Keep my knowledge », and lets Claude
 * write there without asking; `empty` leaves it to be connected.
 */
export default defineSandboxPlugin(KnowledgePlugin, {
  remote: { routes },
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.profile !== "ready" || seed.remoteUrl === null) return
      const url = seed.remoteUrl
      const now = yield* Clock.currentTimeMillis
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const write = (file: string, content: unknown) =>
        Effect.andThen(
          fs.makeDirectory(path.dirname(file), { recursive: true }),
          fs.writeFileString(file, `${JSON.stringify(content, null, 2)}\n`, { mode: 0o600 }),
        )

      yield* SubscriptionRef.set(yield* world, readyWorld(now))
      for (const [name, content] of Object.entries({
        ...waitingFiles(now),
        ...batchFiles(now, url),
      })) {
        yield* write(path.join(seed.dataDirectory, name), content)
      }
      // After them: the server opens what waits as soon as there is an ontology.
      yield* write(path.join(seed.authoredDirectory, "ontology.json"), ONTOLOGY)
      // The agents plugin's folder is beside this one: a seed is told its own alone.
      const agents = path.join(path.dirname(seed.authoredDirectory), "agents")
      yield* write(path.join(agents, `${KEEPER.name}.json`), KEEPER)

      yield* seed.settings.save({ url, embeddingsUrl: url, writesAlone: [url] })
      yield* seed.settings.secret(KnowledgePlugin.settings.password, PASSWORD)
    }),
  cues: [
    defineCue({
      name: "session-teaches",
      routes: ROUTES,
      description: M.text("cue.sessionTeaches"),
      run: () =>
        Effect.gen(function* () {
          const control = yield* SandboxControl
          yield* control.playConversation(KEEPS.id, { action: KEEPER_ACTION })
          const run = yield* control.launch({
            action: KEEPER_ACTION,
            targets: [{ kind: "workspace", id: "api" }],
          })
          yield* control.ended(run)
        }),
    }),
    defineCue({
      name: "neo4j-down",
      routes: ROUTES,
      description: M.text("cue.down"),
      run: () => setDown(true),
    }),
    defineCue({
      name: "neo4j-up",
      routes: ROUTES,
      description: M.text("cue.up"),
      run: () => setDown(false),
    }),
  ],
  conversations: CONVERSATIONS,
})
