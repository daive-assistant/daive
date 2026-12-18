import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  SandboxControl,
  step,
} from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path } from "effect"
import { Hello } from "../shared/plugin.ts"

/** Where the waves are written, in the sandbox's own user home. */
export const WAVES_FILE = "waves.txt"

/** What the plugin has counted already when a `ready` sandbox starts. */
export const SEEDED_COUNT = 3

/** Someone waves back: what the scripted conversation `greets` waits for. */
const wave = defineCue({
  name: "wave",
  description: "Someone waves back",
  routes: ["/*"],
  run: () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const { userHome } = yield* SandboxControl
      const file = path.join(userHome, WAVES_FILE)
      const before = yield* Effect.orElseSucceed(fs.readFileString(file), () => "")
      yield* fs.writeFileString(file, `${before}wave\n`)
    }),
})

/** Only the sandbox loads this: a world for the plugin, a cue, and Claude Code scripted. */
export default defineSandboxPlugin(Hello, {
  // Written as the plugin writes it: a counter that already holds greetings.
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.profile !== "ready") return
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      yield* fs.makeDirectory(seed.dataDirectory, { recursive: true })
      yield* fs.writeFileString(
        path.join(seed.dataDirectory, "counter.json"),
        JSON.stringify({ version: 1, count: SEEDED_COUNT }),
      )
    }),
  cues: [wave],
  // Claude greets through the plugin's tool, then waits for the wave.
  conversations: [
    conversation("greets", {
      turns: [
        [
          step.say("I will greet Ada."),
          step.callDaive(Hello.tools.greet, { name: "Ada" }),
          step.waitCue(wave),
          step.say("Ada waved back."),
        ],
      ],
    }),
  ],
})
