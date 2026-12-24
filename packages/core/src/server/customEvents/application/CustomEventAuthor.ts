import {
  type CustomEventDocument,
  type CustomEventEntry,
  CustomEventsMessages,
  customEventRoute,
  draftLabelOf,
  draftOfLabel,
  isUnderWay,
  LIST_EVENTS_TOOL_NAME,
  Refused,
  TYPE_GUIDE,
} from "@daive/sdk/contracts"
import { authorSessions, problemsForModel, Sessions, sessionTool } from "@daive/sdk/server"
import { Context, Effect, Layer, Schema } from "effect"
import { ToolRegistry } from "../../sessions/index.ts"
import { customEventDraftRoute } from "../domain/entry.ts"
import { AUTHOR_KIND, AUTHOR_OWNER, CustomEventDrafts, DRAFT_FILE } from "./CustomEventDrafts.ts"
import { CustomEventStore } from "./CustomEventStore.ts"

const CHECK = "check_event"
/** A tool of the author by its full name, as the model sees it after `mcp__daive__`. */
const CHECK_TOOL = `${AUTHOR_OWNER}_${CHECK}`
/** The core's tools that read my schemas, which the data of an event may refer to. */
const LIST_SCHEMAS = "core_list_schemas"
const READ_SCHEMA = "core_read_schema"

/** What a conversation of the author is about: the file it writes. */
export type CustomEventSubject =
  | { readonly _tag: "Draft"; readonly id: string }
  | { readonly _tag: "Event"; readonly name: string }

/** The format of an event's file, for the model that writes one. */
export const CUSTOM_EVENT_REFERENCE = `The file (version 1):
- version: 1.
- name: its key and file name, lower case letters, digits and _, 40 at most (e.g. "build_finished"). Everything else names it \`custom.<name>\`. Do not change the name of an event already saved unless the person asks: what records it and the automations on it would no longer find it.
- label: its title in the editors; description: one sentence of when it happens.
- data: a JSON Schema whose root is an object. An event whose name says it all has no field: { "type": "object", "properties": {} }.

Types: ${TYPE_GUIDE}
In this file, always write the JSON Schema form. No field is a file.

Example: { "version": 1, "name": "build_finished", "label": "Build finished", "description": "A build of the project ended, well or not.", "data": { "type": "object", "properties": { "branch": { "type": "string", "format": "branch", "description": "The branch that was built" }, "status": { "type": "string", "enum": ["passed", "failed"] }, "failures": { "type": "integer", "description": "How many tests failed" } }, "required": ["branch", "status"] } }`

/** What the author reads at the end of Claude Code's system prompt. English: a model reads it. */
export const customEventInstructions = (
  about: CustomEventSubject,
) => `You write an event of Daive with the person, in the event's own JSON file. An event is something that happens in their project, with a name and the data it carries: their scripts, their workflows and Claude in a session record it, and their automations start an action when it happens, on conditions about its data. The person sees it in Daive's editor beside this conversation: the editor follows the file live, every save you make shows at once.

${
  about._tag === "Draft"
    ? `The event is a draft: its file is \`${DRAFT_FILE}\` in the current folder. When the person saves it the first time, Daive names it after its \`name\` and moves it to \`<name>.json\` in the folder of all their events, which becomes your current folder: from then on, edit only that file there.`
    : `The event is \`${about.name}\`: its file is \`${about.name}.json\` in the current folder, which holds every event's file. If the person renames it, this conversation follows it: ${CHECK_TOOL} always names the file you write (\`file\`). Edit only that file, never another event's.`
}

How you work:
- Call ${CHECK_TOOL} first: it names your file (\`file\`). Read it, change it with your editing tools, as valid JSON with two spaces, then call ${CHECK_TOOL} again: it lists the problems Daive sees. Fix them until it says none.
- Call ${LIST_EVENTS_TOOL_NAME} to see the events the person already has, to stay consistent or not to make one twice. Call ${LIST_SCHEMAS} for the schemas of the project and ${READ_SCHEMA} to read one. To put one in the data, write it whole and add "x-daive-schema": "<its name>" to it: Daive then follows it when it changes.
- Ask only what you cannot infer. Name what happened, in the past (build_finished, release_published), never an order. Keep the data to references and states: an id, a branch, a status as an enum. An automation compares texts, numbers, booleans and enums; it can give any field to the action it starts. Require only what is always known.
- Give each field a \`description\` that says what it holds: Claude reads it to fill the field.
- Write \`label\` and \`description\` in the language the person writes to you in.
- You write only that file; no shell command, and you never record an event here. Answer in the person's language, briefly: the person reads the change in the editor.

${CUSTOM_EVENT_REFERENCE}`

/**
 * "Create with Claude" for an event: a session that writes the file of a draft, or of an event of
 * mine, beside its editor, with tools that only read. A rename moves the file it writes, so
 * it goes through here (`save`).
 */
export class CustomEventAuthor extends Context.Service<
  CustomEventAuthor,
  {
    readonly open: (input: {
      readonly about: CustomEventSubject
      readonly title?: string | undefined
      readonly fresh?: boolean | undefined
    }) => Effect.Effect<{ readonly session: string }, Refused>
    /** `CustomEventStore.save`; a rename waits for the author's turn to end, then it follows the file. */
    readonly save: (
      document: CustomEventDocument,
      previous: string | null,
      base: string | null,
    ) => Effect.Effect<CustomEventEntry, Refused>
  }
>()("@daive/core/server/customEvents/CustomEventAuthor") {
  static readonly layer = Layer.effect(
    CustomEventAuthor,
    Effect.gen(function* () {
      const sessions = yield* Sessions
      const store = yield* CustomEventStore
      const drafts = yield* CustomEventDrafts
      const registry = yield* ToolRegistry

      const mine = (name: string) =>
        Effect.map(store.current, (all) => all.find((one) => one.name === name))

      yield* registry.register(
        AUTHOR_OWNER,
        sessionTool({
          name: CHECK,
          description:
            "Checks the event file you write: returns its name (file) and the problems Daive sees in it, by field (at). None means it is ready to be saved.",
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
                    "This conversation is not about an event file: there is nothing to check.",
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

      const open = Effect.fn("customEvents.CustomEventAuthor.open")(function* (input: {
        readonly about: CustomEventSubject
        readonly title?: string | undefined
        readonly fresh?: boolean | undefined
      }) {
        const { about, title, fresh } = input
        if (about._tag === "Event" && (yield* mine(about.name)) === undefined) {
          return yield* new Refused({
            message: CustomEventsMessages.text("refused.unknown", { name: about.name }),
          })
        }
        const [subject, cwd, href] =
          about._tag === "Draft"
            ? [
                draftLabelOf(about.id),
                yield* drafts.folderOf(about.id),
                customEventDraftRoute(about.id),
              ]
            : [about.name, store.folder, customEventRoute(about.name)]
        const start = yield* authorSessions({
          owner: AUTHOR_OWNER,
          kind: AUTHOR_KIND,
          anyLabel: AUTHOR_KIND,
          cwd,
          instructions: customEventInstructions(about),
          tools: [CHECK_TOOL, LIST_EVENTS_TOOL_NAME, LIST_SCHEMAS, READ_SCHEMA],
          panel: true,
          href,
          writes: "cwd",
          subjectInTitle: false,
        }).pipe(Effect.provideService(Sessions, sessions))
        return yield* start({ subject, title, fresh })
      })

      const save = Effect.fn("customEvents.CustomEventAuthor.save")(function* (
        document: CustomEventDocument,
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
          return yield* new Refused({ message: CustomEventsMessages.text("refused.authorBusy") })
        }
        const saved = yield* store.save(document, previous, base)
        for (const author of authors) {
          yield* sessions.own(author.id).pipe(
            Effect.flatMap((own) =>
              own.relocate(store.folder, {
                label: saved.name,
                href: customEventRoute(saved.name),
                title: document.label.trim(),
              }),
            ),
            Effect.catch((error) =>
              Effect.logWarning("An event's author did not follow its rename", error.message),
            ),
          )
        }
        return saved
      })

      return CustomEventAuthor.of({ open, save })
    }),
  )
}
