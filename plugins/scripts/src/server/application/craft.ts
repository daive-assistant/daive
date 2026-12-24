import { Crafts, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { ScriptsPlugin } from "../../shared/plugin.ts"
import { SCRIPT_FILE, SCRIPT_PROGRAM } from "../../shared/script.ts"
import { scriptEditorRoute } from "../domain/routes.ts"
import { SCRIPT_REFERENCE, SCRIPT_RULES } from "./Author.ts"
import { MyScripts } from "./MyScripts.ts"
import { ScriptFolders } from "./ScriptFolders.ts"
import { Scripts } from "./Scripts.ts"

/** My scripts, given to Dave. None of what it writes is approved: that stays my gesture. */
export const ScriptCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const scripts = yield* Scripts
    const folders = yield* ScriptFolders
    const mine = yield* MyScripts
    yield* (yield* Crafts).register({
      name: "script",
      description:
        "A small TypeScript program with typed inputs and outputs, launched by hand, by an automation, as a step of a workflow or from a page. The right thing when the work is exact: read or write what a plugin offers, compute, call an address.",
      folder: scripts.folder,
      files: `<name>/${SCRIPT_FILE} and <name>/${SCRIPT_PROGRAM}`,
      reference: Effect.succeed(
        `${SCRIPT_REFERENCE}\n\nWhat you always hold to ("me" is the person):\n${SCRIPT_RULES}`,
      ),
      tools: [ScriptsPlugin.tools.read_modules.fullName],
      list: Effect.gen(function* () {
        yield* scripts.refresh
        const approved = new Map((yield* mine.list).map((one) => [one.name, one.approved]))
        return (yield* scripts.list).map(({ name, file, issues }) => ({
          name,
          label: file.title?.trim() || name,
          description: file.description,
          problems: problemsForModel(issues),
          ...(approved.get(name) === true
            ? {}
            : {
                waits:
                  "The person approves it, by launching it themselves or on its page: until then it asks them before it starts from an automation or a tool, and before each of its writes.",
              }),
          route: scriptEditorRoute(name),
        }))
      }),
      check: (name) =>
        Effect.gen(function* () {
          return { problems: yield* folders.check(yield* scripts.folderOf(name)) }
        }),
      remove: scripts.remove,
    })
  }),
)
