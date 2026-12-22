import { definePlugin, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { TemplatesRpcs } from "./rpcs.ts"
import { Values } from "./template.ts"

/** The Templates plugin, declared once, which every side takes by reference. */
export const TemplatesPlugin = definePlugin("templates", {
  rpcs: TemplatesRpcs,
  tools: {
    list: tool({
      description:
        "Lists the person's templates: rich views (tables, boards, reports) and Markdown texts (a description, a message) you can show them in this conversation with templates_render. Gives each one's name, what it shows, its inputs, and where its data comes from: one of the person's scripts, or you; a Markdown text without a script takes its inputs alone.",
      parameters: Schema.Struct({}),
    }),
    render: tool({
      description:
        "Shows one of the person's templates in this conversation, under this call. Call templates_list first for its name and inputs. A template with a script gets its data from it: the script runs now, and what asks the person still asks. A view without one takes the data you pass. The person sees the view, or the text with a button to copy it: do not repeat what it shows.",
      parameters: Schema.Struct({
        name: Schema.String.annotate({
          description: "The template's name, as templates_list gives it.",
        }),
        inputs: Schema.optionalKey(
          Values.annotate({ description: "The values of its inputs, by name." }),
        ),
        data: Schema.optionalKey(
          Values.annotate({
            description:
              "Its data, by name, in the shape of its samples: only for a view without a script.",
          }),
        ),
      }),
    }),
    check: tool({
      description:
        "Checks the template this conversation writes, and gives its problems: in template.json, in the code of a view, which it compiles (file, line), in a Markdown text (`at`: file:line:column), in what its script is given. Changes nothing the person shows elsewhere.",
      parameters: Schema.Struct({}),
    }),
  },
})
