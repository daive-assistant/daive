import {
  defineServerPlugin,
  PluginContext,
  PluginFiles,
  PluginSettings,
  Plugins,
  SessionRules,
  Sessions,
  SessionTools,
  sessionTool,
} from "@daive/sdk/server"
import { Clock, Context, Effect, Layer, Schema, Stream } from "effect"
import { GreeterMessages } from "../messages.ts"
import { GreeterRpcs } from "../shared/rpcs.ts"

/** How many greetings it gave, kept in its data folder. */
const Count = Schema.Struct({ version: Schema.Literal(1), count: Schema.Number })

/** Its settings, as it reads them: the declared defaults filled. */
const GreeterSettings = Schema.Struct({ greeting: Schema.String })
const DEFAULT_GREETING = "Hello"
const readGreeting = (settings: PluginSettings["Service"]) =>
  settings.read(GreeterSettings).pipe(
    Effect.map((read) => read.greeting),
    Effect.orElseSucceed(() => DEFAULT_GREETING),
  )

/** Greets someone and counts it, from a client or a session. */
class Greetings extends Context.Service<
  Greetings,
  { readonly greet: (name: string) => Effect.Effect<string> }
>()("greeter/Greetings") {
  static readonly layer = Layer.effect(
    Greetings,
    Effect.gen(function* () {
      const settings = yield* PluginSettings
      const file = yield* (yield* PluginFiles).file("greetings/count.json", {
        schema: Count,
        version: 1,
        empty: { version: 1, count: 0 },
      })
      return Greetings.of({
        greet: Effect.fn("greeter.Greetings.greet")(function* (name: string) {
          const { count } = yield* file.update((value) => ({ ...value, count: value.count + 1 }))
          yield* Effect.logInfo("Greeted someone")
          return `${yield* readGreeting(settings)}, ${name} (#${count})`
        }),
      })
    }),
  )
}

const Handlers = GreeterRpcs.toLayer(
  Effect.gen(function* () {
    const context = yield* PluginContext
    const plugins = yield* Plugins
    const greetings = yield* Greetings
    const sessions = yield* Sessions
    return GreeterRpcs.of({
      Greet: ({ name }) => greetings.greet(name),
      About: () =>
        Effect.gen(function* () {
          const listed = yield* plugins.changes.pipe(Stream.runHead)
          return {
            id: context.manifest.id,
            mode: context.mode,
            dataDirectory: context.dataDirectory,
            authoredDirectory: context.authoredDirectory,
            plugins: listed._tag === "Some" ? listed.value.map((one) => one.manifest.id) : [],
          }
        }),
      OpenSession: ({ cwd, permissionMode }) =>
        sessions
          .create({
            cwd,
            ...(permissionMode === undefined ? {} : { permissionMode }),
            origin: { plugin: "greeter", kind: "greeting" },
          })
          .pipe(Effect.map((session) => session.id)),
    })
  }),
)

/** The tool every session gets while the plugin runs. */
const Tool = Layer.effectDiscard(
  Effect.gen(function* () {
    const greetings = yield* Greetings
    const tools = yield* SessionTools
    yield* tools.register(
      sessionTool({
        name: "greet",
        description: "Greets someone by name.",
        parameters: Schema.Struct({
          name: Schema.String.annotate({ description: "Who to greet." }),
        }),
        everywhere: true,
        handler: ({ name }) => greetings.greet(name),
      }),
    )
  }),
)

/**
 * What every session is kept from while the plugin runs: writing in the folder of the current
 * greeting, read again each time a process opens.
 */
const Rules = Layer.effectDiscard(
  Effect.gen(function* () {
    const settings = yield* PluginSettings
    const context = yield* PluginContext
    const rules = yield* SessionRules
    yield* rules.register(
      Effect.map(readGreeting(settings), (greeting) => [
        `Edit(/${context.dataDirectory}/${greeting}/**)`,
      ]),
    )
  }),
)

/** Its "Test connection": whether the key is saved, never its value, and the greeting. */
const Check = Layer.effectDiscard(
  Effect.gen(function* () {
    const settings = yield* PluginSettings
    yield* settings.registerCheck(
      Effect.gen(function* () {
        const key = yield* settings.secret("apiKey")
        return {
          ok: key !== null,
          summary: GreeterMessages.text(key === null ? "checkMissing" : "checkReady"),
          facts: [
            {
              label: GreeterMessages.text("checkKey"),
              value: key === null ? "-" : "•••",
              tone: key === null ? "warn" : "ok",
            },
            {
              label: GreeterMessages.text("checkGreeting"),
              value: yield* readGreeting(settings),
              tone: "neutral",
            },
          ],
          checkedAt: yield* Clock.currentTimeMillis,
        } as const
      }),
    )
  }),
)

/**
 * A test plugin of the core: the smallest one that touches what a plugin brings on the server (its
 * RPCs, a file, a session tool, session rules, a setting, a secret and its connection test), so
 * that the core's tests need no product plugin.
 */
export default defineServerPlugin({
  rpcs: GreeterRpcs,
  layer: Layer.mergeAll(Handlers, Tool, Rules, Check).pipe(Layer.provideMerge(Greetings.layer)),
  settings: [
    {
      type: "text",
      name: "greeting",
      label: GreeterMessages.text("greetingLabel"),
      help: GreeterMessages.text("greetingHelp"),
      default: DEFAULT_GREETING,
      required: true,
    },
    {
      type: "secret",
      name: "apiKey",
      label: GreeterMessages.text("apiKeyLabel"),
      help: GreeterMessages.text("apiKeyHelp"),
    },
  ],
})
