import {
  defineServerPlugin,
  PluginFiles,
  PluginSettings,
  SessionTools,
  sessionTool,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Schema } from "effect"
import { HelloMessages } from "../messages.ts"
import { HelloRpcs } from "../shared/rpcs.ts"

/** The one file the plugin keeps: how many greetings it has given. */
const Counter = Schema.Struct({ version: Schema.Literal(1), count: Schema.Number })

/** The plugin's setting, as it reads it: the project's value, else the saved one, else the default. */
const HelloSettings = Schema.Struct({ greeting: Schema.String })
const DEFAULT_GREETING = "Hello"

/** Greets someone and counts it, whether the page or a session asks. */
class Greetings extends Context.Service<
  Greetings,
  {
    readonly greet: Effect.Effect<{ readonly greeting: string; readonly count: number }>
  }
>()("hello/Greetings") {
  static readonly layer = Layer.effect(
    Greetings,
    Effect.gen(function* () {
      const settings = yield* PluginSettings
      const files = yield* PluginFiles
      return Greetings.of({
        greet: Effect.fn("hello.Greetings.greet")(function* () {
          // Opened at the first greeting, so that a sandbox's seed can write it before.
          const counter = yield* files
            .file("counter.json", { schema: Counter, version: 1, empty: { version: 1, count: 0 } })
            .pipe(Effect.orDie)
          const { count } = yield* counter.update((value) => ({ ...value, count: value.count + 1 }))
          const { greeting } = yield* settings
            .read(HelloSettings)
            .pipe(Effect.orElseSucceed(() => ({ greeting: DEFAULT_GREETING })))
          return { greeting, count }
        })(),
      })
    }),
  )
}

const Handlers = HelloRpcs.toLayer(
  Effect.gen(function* () {
    const greetings = yield* Greetings
    return {
      Greet: ({ name }) =>
        greetings.greet.pipe(
          Effect.map(({ greeting, count }) => ({
            text: HelloMessages.text("greeting", { greeting, name, count }),
            count,
          })),
        ),
    }
  }),
)

/** The tool every session gets while the plugin runs: Claude greets through the same counter. */
const Tool = Layer.effectDiscard(
  Effect.gen(function* () {
    const greetings = yield* Greetings
    const tools = yield* SessionTools
    yield* tools.register(
      sessionTool({
        name: "greet",
        description: "Greets someone by name, and counts the greeting.",
        parameters: Schema.Struct({
          name: Schema.String.annotate({ description: "Who to greet." }),
        }),
        everywhere: true,
        label: HelloMessages.text("toolLabel"),
        handler: ({ name }) =>
          greetings.greet.pipe(Effect.map((greeted) => ({ name, ...greeted }))),
      }),
    )
  }),
)

export default defineServerPlugin({
  rpcs: HelloRpcs,
  layer: Layer.mergeAll(Handlers, Tool).pipe(Layer.provideMerge(Greetings.layer)),
  settings: [
    {
      type: "text",
      name: "greeting",
      label: HelloMessages.text("greetingLabel"),
      help: HelloMessages.text("greetingHelp"),
      default: DEFAULT_GREETING,
      required: true,
    },
  ],
})
