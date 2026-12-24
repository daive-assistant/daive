import {
  draftLabelOf,
  draftOfLabel,
  identityOf,
  isUnderWay,
  mySchemaName,
  namedSchemasOf,
  Refused,
  type SchemaDocument,
  type SchemaEntry,
  SchemasMessages,
  schemaOfType,
  type Text,
  TYPE_GUIDE,
} from "@daive/sdk/contracts"
import { authorSessions, problemsForModel, Sessions, sessionTool } from "@daive/sdk/server"
import { Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { Catalog } from "../../catalog/index.ts"
import { ToolRegistry } from "../../sessions/index.ts"
import { schemaDraftRoute, schemaRoute } from "../domain/entry.ts"
import { AUTHOR_KIND, AUTHOR_OWNER, DRAFT_FILE, SchemaDrafts } from "./SchemaDrafts.ts"
import { SchemaStore } from "./SchemaStore.ts"

const LIST = "list_schemas"
const READ = "read_schema"
const CHECK = "check_schema"
/** A tool of the author by its full name, as the model sees it after `mcp__daive__`. */
const full = (name: string) => `${AUTHOR_OWNER}_${name}`

/** What a conversation of the author is about: the file it writes. */
export type SchemaSubject =
  | { readonly _tag: "Draft"; readonly id: string }
  | { readonly _tag: "Schema"; readonly name: string }

/** The format of a schema's file, for the model that writes one. */
export const SCHEMA_REFERENCE = `The file (version 1):
- version: 1.
- name: its key and file name, lower case letters, digits and _, 40 at most (e.g. "finding"). Do not change the name of a schema already saved unless the person asks.
- label: its title in the editors; description: one sentence of what a value of it is.
- schema: a JSON Schema whose root is an object with fields, an array, or a string with an enum.
- keyField (optional, for an object): the field that is the key of an item, required and a line of text or an integer, its own for each item (an email, a number); without it, Daive gives each item an id.
- labelField (optional, for an object): the field an item is called by when the person picks one; without it, its title, name or label.

A relation is a field that points to an item kept elsewhere instead of holding it: { "type": "object", "x-daive-target": "<name>" }, where the name is that of any object schema (schemas.contact, gitlab.project.row) or of a kind of target (gitlab.merge_request). An array of those is a relation to several. The person then picks the item, or the items, in a list. Prefer it to a copy when the other thing lives on its own.

Types: ${TYPE_GUIDE}
In this file, always write the JSON Schema form. No field is a file.

Example: { "version": 1, "name": "finding", "label": "Finding", "description": "One problem found in a review.", "schema": { "type": "object", "properties": { "file": { "type": "string", "format": "path", "description": "The file it is in, from the root" }, "line": { "type": "integer" }, "severity": { "type": "string", "enum": ["minor", "major"] }, "message": { "type": "string", "format": "markdown", "description": "What is wrong, and why" } }, "required": ["file", "severity", "message"] } }`

/** What the author reads at the end of Claude Code's system prompt. English: a model reads it. */
export const schemaInstructions = (
  about: SchemaSubject,
) => `You write a schema of Daive with the person, in the schema's own JSON file. A schema is a type with a name: the person gives it to the inputs and outputs of their agents, scripts and workflows, which refer to it: a change here changes them all at once. The person sees it in Daive's editor beside this conversation: the editor follows the file live, every save you make shows at once.

${
  about._tag === "Draft"
    ? `The schema is a draft: its file is \`${DRAFT_FILE}\` in the current folder. When the person saves it the first time, Daive names it after its \`name\` and moves it to \`<name>.json\` in the folder of all the schemas, which becomes your current folder: from then on, edit only that file there.`
    : `The schema is \`${about.name}\`: its file is \`${about.name}.json\` in the current folder, which holds every schema's file. If the person renames it, this conversation follows it: ${full(CHECK)} always names the file you write (\`file\`). Edit only that file, never another schema's.`
}

How you work:
- Call ${full(CHECK)} first: it names your file (\`file\`). Read it, change it with your editing tools, as valid JSON with two spaces, then call ${full(CHECK)} again: it lists the problems Daive sees. Fix them until it says none.
- Call ${full(LIST)} to see the schemas there are, mine and those the plugins give (to stay consistent, or not to make one twice), ${full(READ)} to read one. To put one in this schema, write it whole and add "x-daive-schema": "<its name>" to it: Daive then follows it when it changes.
- Ask only what you cannot infer. Prefer few fields, each with a clear name and a \`description\` that says what it holds: Claude reads it to fill the field. Require only what is always there.
- Write \`label\` and \`description\` in the language the person writes to you in.
- You write only that file; no shell command. Answer in the person's language, briefly: the person reads the change in the editor.

${SCHEMA_REFERENCE}`

/** The words of a label for the model; its key when it is a text of a plugin. */
const wordsOf = (text: Text) => ("literal" in text ? text.literal : text.key)

/**
 * "Create with Claude" for a schema: a session that writes the file of a draft, or of a schema of
 * mine, beside its editor, with three tools that only read. A rename moves the file it writes, so
 * it goes through here (`save`).
 */
export class SchemaAuthor extends Context.Service<
  SchemaAuthor,
  {
    readonly open: (input: {
      readonly about: SchemaSubject
      readonly title?: string | undefined
      readonly fresh?: boolean | undefined
    }) => Effect.Effect<{ readonly session: string }, Refused>
    /** `SchemaStore.save`; a rename waits for the author's turn to end, then it follows the file. */
    readonly save: (
      document: SchemaDocument,
      previous: string | null,
      base: string | null,
    ) => Effect.Effect<SchemaEntry, Refused>
  }
>()("@daive/core/server/schemas/SchemaAuthor") {
  static readonly layer = Layer.effect(
    SchemaAuthor,
    Effect.gen(function* () {
      const sessions = yield* Sessions
      const store = yield* SchemaStore
      const drafts = yield* SchemaDrafts
      const catalog = yield* Catalog
      const registry = yield* ToolRegistry

      const mine = (name: string) =>
        Effect.map(store.current, (all) => all.find((one) => one.name === name))
      const listed = Effect.map(
        Stream.runHead(catalog.snapshot),
        Option.match({ onNone: () => [], onSome: namedSchemasOf }),
      )

      yield* registry.register(
        AUTHOR_OWNER,
        sessionTool({
          name: LIST,
          description:
            "Lists the schemas of Daive: those the person wrote (mine) and those its plugins give, by name, with one line each.",
          parameters: Schema.Struct({}),
          handler: () =>
            Effect.map(listed, (all) =>
              all.map((one) => ({
                name: one.name,
                label: wordsOf(one.label),
                description: one.description,
                mine: one.mine === true,
                // Whether a relation can point to it.
                relatable: identityOf(one) !== null,
              })),
            ),
        }),
      )
      yield* registry.register(
        AUTHOR_OWNER,
        sessionTool({
          name: READ,
          description:
            "Reads the schema `name` of Daive (as list_schemas names it), as JSON Schema.",
          parameters: Schema.Struct({
            name: Schema.String.annotate({
              description: `Its name, e.g. ${mySchemaName("finding")}.`,
            }),
          }),
          handler: ({ name }) =>
            Effect.gen(function* () {
              const found = (yield* listed).find((one) => one.name === name)
              if (found === undefined) {
                return yield* Effect.fail({ message: `No schema is named ${name}.` })
              }
              const identity = identityOf(found)
              return {
                name,
                description: found.description,
                schema: schemaOfType(found.type),
                ...(identity === null
                  ? {}
                  : { keyField: identity.key, labelField: identity.label }),
              }
            }),
        }),
      )
      yield* registry.register(
        AUTHOR_OWNER,
        sessionTool({
          name: CHECK,
          description:
            "Checks the schema file you write: returns its name (file) and the problems Daive sees in it, by field (at). None means it is ready to be saved.",
          parameters: Schema.Struct({}),
          handler: (_, call) =>
            Effect.gen(function* () {
              const { origin } = call.session
              const label =
                origin?.plugin === AUTHOR_OWNER && origin.kind === AUTHOR_KIND ? origin.label : null
              const draft = draftOfLabel(label)
              const entry =
                draft !== null
                  ? yield* drafts
                      .entry(draft)
                      .pipe(Effect.mapError(() => ({ message: "The draft is gone." })))
                  : label == null
                    ? undefined
                    : yield* mine(label)
              if (entry === undefined) {
                return yield* Effect.fail({
                  message:
                    "This conversation is not about a schema file: there is nothing to check.",
                })
              }
              return {
                file: draft !== null ? DRAFT_FILE : `${entry.name}.json`,
                readable: entry.document !== null,
                problems: problemsForModel(entry.issues),
              }
            }),
        }),
      )

      const open = Effect.fn("schemas.SchemaAuthor.open")(function* (input: {
        readonly about: SchemaSubject
        readonly title?: string | undefined
        readonly fresh?: boolean | undefined
      }) {
        const { about, title, fresh } = input
        if (about._tag === "Schema" && (yield* mine(about.name)) === undefined) {
          return yield* new Refused({
            message: SchemasMessages.text("refused.unknown", { name: about.name }),
          })
        }
        const [subject, cwd, href] =
          about._tag === "Draft"
            ? [draftLabelOf(about.id), yield* drafts.folderOf(about.id), schemaDraftRoute(about.id)]
            : [about.name, store.folder, schemaRoute(about.name)]
        const start = yield* authorSessions({
          owner: AUTHOR_OWNER,
          kind: AUTHOR_KIND,
          anyLabel: AUTHOR_KIND,
          cwd,
          instructions: schemaInstructions(about),
          tools: [LIST, READ, CHECK].map(full),
          panel: true,
          href,
          writes: "cwd",
          subjectInTitle: false,
        }).pipe(Effect.provideService(Sessions, sessions))
        return yield* start({ subject, title, fresh })
      })

      const save = Effect.fn("schemas.SchemaAuthor.save")(function* (
        document: SchemaDocument,
        previous: string | null,
        base: string | null,
      ) {
        if (previous === null || previous === document.name) {
          return yield* store.save(document, previous, base)
        }
        const authors = (yield* sessions.list).filter(
          ({ origin }) =>
            origin?.plugin === AUTHOR_OWNER &&
            origin.kind === AUTHOR_KIND &&
            origin.label === previous,
        )
        if (authors.some((one) => isUnderWay(one.status))) {
          return yield* new Refused({ message: SchemasMessages.text("refused.authorBusy") })
        }
        const saved = yield* store.save(document, previous, base)
        for (const author of authors) {
          yield* sessions.own(author.id).pipe(
            Effect.flatMap((own) =>
              own.relocate(store.folder, {
                label: saved.name,
                href: schemaRoute(saved.name),
                title: document.label.trim(),
              }),
            ),
            Effect.catch((error) =>
              Effect.logWarning("A schema's author did not follow its rename", error.message),
            ),
          )
        }
        return saved
      })

      return SchemaAuthor.of({ open, save })
    }),
  )
}
