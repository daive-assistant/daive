import { Effort, literal, MODEL_ALIASES } from "@daive/sdk/contracts"
import { definePlugin, notice, setting, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { ScriptMessages } from "../messages.ts"
import { ScriptRpcs } from "./rpcs.ts"

/** The choice that leaves the model or the effort of the Author's sessions to Claude Code. */
export const CLAUDE_CODE_CHOICE = "default"

/**
 * The scripts plugin, declared once: its RPCs, which every side and the tests take by reference,
 * how the sessions of its Author open (`settings`), the notice of what a script tells me
 * (`message`), and the tools of its Author (`ScriptsPlugin.tools.check_script`), which only the
 * sessions that name them get.
 */
export const ScriptsPlugin = definePlugin("scripts", {
  rpcs: ScriptRpcs,
  settings: {
    // Aliases, never the id of a version: Claude Code reads each as its latest model.
    authorModel: setting.select<typeof CLAUDE_CODE_CHOICE | (typeof MODEL_ALIASES)[number]>({
      label: ScriptMessages.text("settings.authorModel"),
      help: ScriptMessages.text("settings.authorModel.help"),
      section: ScriptMessages.text("settings.author"),
      options: [
        { value: CLAUDE_CODE_CHOICE, label: ScriptMessages.text("choice.default") },
        ...MODEL_ALIASES.map((value) => ({
          value,
          label: literal(`${value.charAt(0).toUpperCase()}${value.slice(1)}`),
        })),
      ],
      default: CLAUDE_CODE_CHOICE,
    }),
    authorEffort: setting.select<typeof CLAUDE_CODE_CHOICE | Effort>({
      label: ScriptMessages.text("settings.authorEffort"),
      help: ScriptMessages.text("settings.authorEffort.help"),
      section: ScriptMessages.text("settings.author"),
      options: [
        { value: CLAUDE_CODE_CHOICE, label: ScriptMessages.text("choice.default") },
        ...Effort.literals.map((value) => ({
          value,
          label: ScriptMessages.text(`effort.${value}`),
        })),
      ],
      default: CLAUDE_CODE_CHOICE,
    }),
    // Not `plan`: an author that only plans writes nothing. `auto` holds within my own mode, as
    // for any session a plugin opens.
    authorMode: setting.select({
      permission: true,
      label: ScriptMessages.text("settings.authorMode"),
      help: ScriptMessages.text("settings.authorMode.help"),
      section: ScriptMessages.text("settings.author"),
      options: [
        { value: "default", label: ScriptMessages.text("mode.default") },
        { value: "acceptEdits", label: ScriptMessages.text("mode.acceptEdits") },
        { value: "auto", label: ScriptMessages.text("mode.auto") },
      ],
      default: "acceptEdits",
    }),
  },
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
        "Without `module`: the modules a script imports (daive:core, daive:actions, daive:variables, and one daive:<plugin> per plugin), and for each plugin its functions (name to import, id to declare in writes, what it does, whether it writes and so asks me unless declared, whether it takes a target) and its store's kinds of row. With `module` (e.g. daive:core, daive:gitlab): its types, as TypeScript, with each function's documentation.",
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
