import { definePlugin, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { PagesRpcs } from "./rpcs.ts"

/**
 * The Pages plugin, declared once, which every side takes by reference. A page is no action: it
 * launches my script as I do. Its tools are its author's, and only read.
 */
export const PagesPlugin = definePlugin("pages", {
  rpcs: PagesRpcs,
  tools: {
    find_parts: tool({
      description:
        "Lists what a page can be made of in this project: the kinds of target it may open on, each with its fields and their types, and the person's templates, each with its inputs, its outputs when it is a form, and the script it reads its data from. The person's scripts are in scripts_list_scripts.",
      parameters: Schema.Struct({}),
    }),
    check: tool({
      description:
        "Checks the page this conversation writes: page.json, its view (compiled: file, line), its script (syntax, modules, script.json), and how they join. Changes nothing and runs nothing.",
      parameters: Schema.Struct({}),
    }),
  },
})
