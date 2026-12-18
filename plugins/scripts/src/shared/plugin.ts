import { definePlugin, notice, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { ScriptMessages } from "../messages.ts"
import { ScriptRpcs } from "./rpcs.ts"

/**
 * The scripts plugin, declared once: its RPCs, which every side and the tests take by reference,
 * the notice of what a script tells me (`message`), and the tools of its Author
 * (`ScriptsPlugin.tools.check_script`), which only the sessions that name them get.
 */
export const ScriptsPlugin = definePlugin("scripts", {
  rpcs: ScriptRpcs,
  notices: {
    message: notice({
      label: ScriptMessages.text("notice.message"),
      help: ScriptMessages.text("notice.messageHelp"),
      level: "info",
    }),
  },
  tools: {
    list_scripts: tool({
      description:
        "Lists my scripts in Daive: for each, its name (its folder), title, description, the names of its inputs and outputs, the kinds of target it launches from, the writes it declares, and how many problems it has.",
      parameters: Schema.Struct({}),
    }),
    read_script: tool({
      description:
        "Reads my script `name`: its script.json (as an object), its script.ts, and the paths of the other files of its folder.",
      parameters: Schema.Struct({
        name: Schema.String.annotate({
          description: "The script's name, e.g. ready-for-review.",
        }),
      }),
    }),
    read_modules: tool({
      description:
        "Without `module`: the modules a script imports (daive:core, daive:actions, and one daive:<plugin> per plugin), and for each plugin its functions (name to import, id to declare in writes, what it does, whether it writes and so asks me unless declared, whether it takes a target) and its store's kinds of row. With `module` (e.g. daive:core, daive:gitlab): its types, as TypeScript, with each function's documentation.",
      parameters: Schema.Struct({
        module: Schema.optionalKey(
          Schema.String.annotate({ description: "A module's specifier, e.g. daive:gitlab." }),
        ),
      }),
    }),
    check_script: tool({
      description:
        "Checks the script you write, your current folder, without running it: the files it holds, and the problems Daive sees, by field of script.json (at) or by file (path): its fields, its declared writes against the functions of this Daive, the syntax of each TypeScript file as Node runs it, and the modules of Daive it imports that this Daive does not give. None means it is ready for the person to test and save. It also says what it cannot check.",
      parameters: Schema.Struct({}),
    }),
  },
})
