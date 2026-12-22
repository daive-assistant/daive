import { createHash } from "node:crypto"
import { OutputSpec, Refused, type Value } from "@daive/sdk/contracts"
import { PluginContext, PluginFiles } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  Random,
  Schema,
  type Stream,
  SubscriptionRef,
} from "effect"
import { TemplatesMessages } from "../../messages.ts"
import { Values } from "../../shared/template.ts"
import { COMPILED_FOLDER } from "./Compiler.ts"

/** The compilation a template is shown with on this machine. */
const Pointer = Schema.Struct({
  /** Its key among the compiled (`Compiler`), and the digest of the code it was made from. */
  key: Schema.String,
  digest: Schema.String,
  at: Schema.Number,
})
export type Pointer = typeof Pointer.Type

const ShownFile = Schema.Struct({
  version: Schema.Literal(1),
  templates: Schema.Record(Schema.String, Pointer),
})

/** A template shown in a conversation, or by a run of a form or a page. */
const RenderFile = Schema.Struct({
  version: Schema.Literal(1),
  template: Schema.String,
  title: Schema.String,
  inputs: Values,
  data: Values,
  run: Schema.NullOr(Schema.String),
  /** A form's outputs; none for a view, or a page I read. */
  outputs: Schema.optionalKey(Schema.Array(OutputSpec)),
  /** The compilation a view showed with. */
  compiled: Schema.optionalKey(Pointer),
  /** The text a Markdown template gave, and the digest of the template it was made from. */
  markdown: Schema.optionalKey(Schema.Struct({ text: Schema.String, digest: Schema.String })),
  at: Schema.Number,
})
export type RenderFile = typeof RenderFile.Type

/** The number of the view the run `run` of a form or a page shows: always the same. */
export const renderOfRun = (run: string): string =>
  createHash("sha256").update(run).digest("hex").slice(0, 32)

const RENDERS_FOLDER = "renders"
const RENDER_ID = /^[a-z0-9]{8,32}$/
const DAY = 24 * 60 * 60 * 1_000

/** How long a view stays readable in its conversation, and a compilation nobody shows is kept. */
const KEPT = { renders: 90 * DAY, compiled: 2 * DAY } as const

const decodeRender = Schema.decodeUnknownOption(Schema.fromJsonString(RenderFile))

/**
 * What is shown of my templates on this machine, in the plugin's data (never in git): the
 * compilation each is shown with (`shown.json`), moved by my Compile alone, and each view Claude
 * showed (`renders/<id>.json`), so that a conversation shows again what it showed. What nothing
 * names any more goes when Daive starts.
 */
export class Shown extends Context.Service<
  Shown,
  {
    readonly current: Effect.Effect<Readonly<Record<string, Pointer>>>
    readonly changes: Stream.Stream<Readonly<Record<string, Pointer>>>
    readonly set: (name: string, pointer: Pointer) => Effect.Effect<void>
    readonly forget: (name: string) => Effect.Effect<void>
    /** Keeps a view, under `id` when it has one already (`renderOfRun`); its number. */
    readonly keepRender: (
      render: Omit<RenderFile, "version" | "at">,
      id?: string,
    ) => Effect.Effect<string>
    readonly dropRender: (id: string) => Effect.Effect<void>
    readonly render: (id: string) => Effect.Effect<RenderFile, Refused>
  }
>()("@daive/plugin-templates/Shown") {
  static readonly layer = Layer.effect(
    Shown,
    Effect.gen(function* () {
      const files = yield* PluginFiles
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const { dataDirectory } = yield* PluginContext
      const file = yield* files
        .file("shown.json", { schema: ShownFile, version: 1, empty: { version: 1, templates: {} } })
        .pipe(Effect.orDie)
      const state = yield* SubscriptionRef.make<Readonly<Record<string, Pointer>>>(
        (yield* file.read).templates,
      )
      const change = (f: (held: Readonly<Record<string, Pointer>>) => Record<string, Pointer>) =>
        Effect.gen(function* () {
          const next = yield* file.update((held) => ({ version: 1, templates: f(held.templates) }))
          yield* SubscriptionRef.set(state, next.templates)
        })

      const nameOf = (id: string) => path.join(RENDERS_FOLDER, `${id}.json`)
      const readRender = (name: string) =>
        fs.readFileString(path.join(dataDirectory, RENDERS_FOLDER, name)).pipe(
          Effect.map((text) => decodeRender(text)),
          Effect.map((read) => (read._tag === "Some" ? read.value : null)),
          Effect.orElseSucceed(() => null),
        )

      const namesIn = (folder: string) =>
        fs
          .readDirectory(path.join(dataDirectory, folder))
          .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))

      yield* Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const named = new Set(
          Object.values(yield* SubscriptionRef.get(state)).map((one) => one.key),
        )
        for (const name of yield* namesIn(RENDERS_FOLDER)) {
          const render = yield* readRender(name)
          if (render !== null && now - render.at < KEPT.renders) {
            if (render.compiled !== undefined) named.add(render.compiled.key)
          } else yield* fs.remove(path.join(dataDirectory, RENDERS_FOLDER, name))
        }
        for (const name of yield* namesIn(COMPILED_FOLDER)) {
          if (named.has(name.replace(/\.json$/, ""))) continue
          const at = path.join(dataDirectory, COMPILED_FOLDER, name)
          const info = yield* fs.stat(at)
          const changed = info.mtime._tag === "Some" ? info.mtime.value.getTime() : 0
          if (now - changed > KEPT.compiled) yield* fs.remove(at)
        }
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning("Old views of the templates could not be cleaned", error.message),
        ),
        Effect.forkScoped,
      )

      return Shown.of({
        current: SubscriptionRef.get(state),
        changes: SubscriptionRef.changes(state),
        set: Effect.fn("templates.Shown.set")(function* (name: string, pointer: Pointer) {
          yield* change((held) => ({ ...held, [name]: pointer }))
        }),
        forget: Effect.fn("templates.Shown.forget")(function* (name: string) {
          yield* change((held) => {
            const { [name]: _, ...rest } = held
            return rest
          })
        }),
        keepRender: Effect.fn("templates.Shown.keepRender")(function* (render, named) {
          const at = yield* Clock.currentTimeMillis
          const id =
            named ?? `${at.toString(36)}${Math.floor((yield* Random.next) * 36 ** 8).toString(36)}`
          const kept = yield* files
            .file(nameOf(id), {
              schema: RenderFile,
              version: 1,
              empty: { version: 1, at, ...render },
            })
            .pipe(Effect.orDie)
          yield* kept.write({ version: 1, at, ...render })
          return id
        }),
        dropRender: Effect.fn("templates.Shown.dropRender")(function* (id: string) {
          if (!RENDER_ID.test(id)) return
          yield* Effect.ignore(fs.remove(path.join(dataDirectory, nameOf(id)), { force: true }))
        }),
        render: Effect.fn("templates.Shown.render")(function* (id: string) {
          const read = RENDER_ID.test(id) ? yield* readRender(`${id}.json`) : null
          if (read === null) {
            return yield* new Refused({ message: TemplatesMessages.text("refused.render") })
          }
          return read
        }),
      })
    }),
  )
}

/** The most data a view is given, as JSON. */
export const DATA_BYTES = 2 * 1024 * 1024

/** The size of `values` as JSON, in bytes. */
export const bytesOf = (values: Readonly<Record<string, Value>>): number =>
  Buffer.byteLength(JSON.stringify(values))
