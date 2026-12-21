import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  SandboxControl,
  sourceFile,
  step,
} from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path, Schema } from "effect"
import { Greeter } from "../shared/plugin.ts"

/** Where the visitors the cue lets in are written, in the sandbox's own user home. */
export const VISITORS_FILE = "visitors.txt"

/** The name of its fake program, which appends its arguments to `<HOME>/greet-calls.jsonl`. */
export const GREET_CLI = "greet"

/** What its seed writes in its folder for what the person writes with it. */
export const AUTHORED_SEED_FILE = "seeded.json"

/** What the cue `keep` writes in the plugin's folder for what the person writes, and in its data. */
export const KEPT_FILE = "kept.txt"

/** Writes `name` at the end of the visitors' file. */
const visit = (name: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { userHome } = yield* SandboxControl
    const file = path.join(userHome, VISITORS_FILE)
    const before = yield* Effect.orElseSucceed(fs.readFileString(file), () => "")
    yield* fs.writeFileString(file, `${before}${name}\n`)
  })

export default defineSandboxPlugin(Greeter, {
  seed: (seed) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      yield* seed.settings.save({ greeting: "Welcome" })
      yield* seed.settings.secret(Greeter.settings.apiKey, "sandbox-only-key")
      yield* fs.writeFileString(path.join(seed.dataDirectory, "seeded.txt"), seed.profile)
      // What the person would have written with it, made where the plugin keeps it.
      yield* fs.makeDirectory(seed.authoredDirectory, { recursive: true })
      yield* fs.writeFileString(path.join(seed.authoredDirectory, AUTHORED_SEED_FILE), seed.profile)
      if (seed.profile === "ready") {
        // Its first turn runs as the sandbox starts: what it said is there to read.
        yield* seed.sessions.create({
          workspace: "api",
          title: "Greet the visitors",
          firstMessage: "/conversation greets",
        })
      }
    }),
  cues: [
    defineCue({
      name: "visitor",
      description: "A visitor comes in",
      args: Schema.Struct({ name: Schema.optionalKey(Schema.String) }),
      routes: ["/*"],
      run: ({ name }) => visit(name ?? "Ada"),
    }),
    defineCue({
      name: "keep",
      description: "A colleague's file arrives",
      args: Schema.Struct({ text: Schema.String }),
      run: ({ text }, cue) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          yield* fs.makeDirectory(cue.authoredDirectory, { recursive: true })
          yield* fs.writeFileString(path.join(cue.authoredDirectory, KEPT_FILE), `authored:${text}`)
          yield* fs.writeFileString(path.join(cue.dataDirectory, KEPT_FILE), `data:${text}`)
        }),
    }),
    defineCue({
      name: "broken",
      description: "A cue that fails",
      run: () => Effect.fail("the door is stuck"),
    }),
  ],
  clis: [{ name: GREET_CLI, program: sourceFile(import.meta.url, "../runtime/greet") }],
  conversations: [conversation("greets", { turns: [[step.say("Hello from the lobby.")]] })],
})
