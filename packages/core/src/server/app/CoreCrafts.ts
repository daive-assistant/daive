import {
  CORE_SOURCE,
  customEventRoute,
  type Issue,
  TYPE_GUIDE,
  VARIABLE_BYTES,
  variableRoute,
} from "@daive/sdk/contracts"
import { type CraftItem, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { CUSTOM_EVENT_REFERENCE, CustomEventStore } from "../customEvents/index.ts"
import { CraftRegistry } from "../dave/index.ts"
import { SCHEMA_REFERENCE, SchemaStore, schemaRoute } from "../schemas/index.ts"
import { VariableStore } from "../variables/index.ts"

/** The format of a variable's file, for the model that writes one. */
const VARIABLE_REFERENCE = `A variable is a constant of the project with a type: a list of people, an address, a threshold. A script or a workflow's code step reads it with import { name } from "daive:variables"; an agent or a workflow refers to it as {{ vars.name }}. Never a secret, a file nor a target.

The file (version 1):
- version: 1.
- name: its key and file name, what the code imports: a letter first, then letters, digits and _, 40 at most, camelCase (e.g. "reviewers"). No JavaScript word.
- description: one sentence of what it is for, or "".
- type: its type, below; or { "schema": "schemas.<name>", ... } as core_read_schema gives a schema of the project.
- value: what it holds, of that type, ${VARIABLE_BYTES} bytes of JSON at most.

Types: ${TYPE_GUIDE}

The person approves its value on this machine, on its page: until then, what uses it still runs when they launch it, but nothing that uses it starts alone.

Example: { "version": 1, "name": "reviewers", "description": "Who reviews the backend.", "type": { "list": "string" }, "value": ["ada", "grace"] }`

const itemOf = (
  entry: { readonly name: string; readonly issues: ReadonlyArray<Issue> },
  words: { readonly label?: string; readonly description?: string } | null,
  route: string,
): CraftItem => ({
  name: entry.name,
  label: words?.label?.trim() || entry.name,
  ...(words?.description ? { description: words.description } : {}),
  problems: problemsForModel(entry.issues),
  route,
})

/** What I make with the core itself, given to Dave: my schemas, my variables, my events. */
export const CoreCrafts = Layer.effectDiscard(
  Effect.gen(function* () {
    const crafts = yield* CraftRegistry
    const schemas = yield* SchemaStore
    const variables = yield* VariableStore
    const events = yield* CustomEventStore
    yield* crafts.register(CORE_SOURCE, {
      name: "schema",
      description:
        "A type with a name, shared by the inputs and outputs of several agents, scripts, workflows, views and events: change it once, all follow.",
      folder: schemas.folder,
      files: "<name>.json",
      reference: Effect.succeed(SCHEMA_REFERENCE),
      tools: ["core_list_schemas", "core_read_schema"],
      list: Effect.map(schemas.current, (all) =>
        all.map((one) => itemOf(one, one.document, schemaRoute(one.name))),
      ),
      remove: schemas.remove,
    })
    yield* crafts.register(CORE_SOURCE, {
      name: "variable",
      description: "A typed constant of the project, used by agents, scripts and workflows.",
      folder: variables.folder,
      files: "<name>.json",
      reference: Effect.succeed(VARIABLE_REFERENCE),
      list: Effect.map(variables.current, (all) =>
        all.map((one) => ({
          ...itemOf(
            one,
            one.document === null ? null : { description: one.document.description },
            variableRoute(one.name),
          ),
          ...(one.approved
            ? {}
            : { waits: "The person approves its value on this machine, on its page." }),
        })),
      ),
      remove: variables.remove,
    })
    yield* crafts.register(CORE_SOURCE, {
      name: "event",
      description:
        "Something that happens in the project, with a name and data: scripts, workflows and sessions record it, automations start on it.",
      folder: events.folder,
      files: "<name>.json",
      reference: Effect.succeed(CUSTOM_EVENT_REFERENCE),
      list: Effect.map(events.current, (all) =>
        all.map((one) => itemOf(one, one.document, customEventRoute(one.name))),
      ),
      remove: events.remove,
    })
  }),
)
