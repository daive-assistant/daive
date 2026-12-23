import {
  coreCatalogs,
  draftLabelOf,
  draftOfLabel,
  hintOfWorkspace,
  isRequired,
  issueText,
  subjectKey,
  type Text,
  upcoming,
  whenText,
} from "@daive/sdk/contracts"
import { CatalogRegistry, formatters } from "@daive/sdk/i18n"
import { authorSessions, Sessions, SessionTools, Workspaces } from "@daive/sdk/server"
import { Clock, Effect, Layer } from "effect"
import { ScheduleMessages } from "../../messages.ts"
import { actionInfoOf, runsAnywhere } from "../../shared/actions.ts"
import { FREQUENCY, scheduleIssues } from "../../shared/document.ts"
import { SchedulesPlugin } from "../../shared/plugin.ts"
import { draftRoute, PLUGIN_ID } from "../../shared/routes.ts"
import { AUTHOR_KIND, DRAFT_FILE, ScheduleDrafts } from "./ScheduleDrafts.ts"
import { ScheduleRules } from "./ScheduleRules.ts"
import { localZone } from "./zone.ts"

/** The full name of one of the author's tools, as the model sees it after `mcp__daive__`. */
const toolOf = (name: keyof typeof SchedulesPlugin.tools) => SchedulesPlugin.tools[name].fullName

/** The tools of the author docked beside the editor: every one only reads. */
export const AUTHOR_TOOLS = ["find_actions", "find_workspaces", "check_schedule"] as const

/** How many next times `check_schedule` gives. */
const NEXT_TIMES = 5

/** What the author reads of a schedule's file, in English (a model reads it). */
export const SCHEDULE_REFERENCE = `The document (version 1):
- version: 1.
- label: a short name, in the person's words (80 characters at most).
- when: when it runs, in the machine's own time zone, one of:
  { "_tag": "Days", "days": ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], "at": ["09:00"] } (the days it runs on, one time or more; every day: the seven days),
  { "_tag": "Every", "minutes": 30, "between": ["08:00", "19:00"], "days": ["mon", "tue"] } (between and days are optional),
  { "_tag": "Monthly", "day": 1, "at": "09:00" } (day: 1 to 31, or "last"),
  { "_tag": "Cron", "expression": "0 9 * * 1-5" } (only when none of the others says it).
- action: what it runs: "<kind>:<name>" as ${toolOf("find_actions")} gives it, or "session:new" for a new session of Claude Code with a message.
- inputs: the values of the action's inputs, by name. For "session:new": { "message": "<the whole task, as the person would write it>" }.
- workspace: { "repo": "<host/path>" or null, "name": "<name>" }, exactly as ${toolOf("find_workspaces")} gives it; one of the action's \`onlyIn\` when it has some. Leave it out for an action that says \`noWorkspace\`: it needs none.
- late: { "run": "once", "within": 720 } (a time missed while Daive was not running runs once when it opens, within that many minutes; null: however late), or { "run": "skip", "within": null }. Leave it out for the default (once, within 12 hours).

A new session runs at most ${FREQUENCY.newSession} times a day; an action that opens Claude, at most every 15 minutes.

Example: { "version": 1, "label": "Merged yesterday", "when": { "_tag": "Days", "days": ["mon", "tue", "wed", "thu", "fri"], "at": ["08:00"] }, "action": "session:new", "inputs": { "message": "Summarize what merged yesterday." }, "workspace": { "repo": "gitlab.example.com/team/api", "name": "api" } }`

/** What the author reads at the end of Claude Code's system prompt. English: a model reads it. */
export const authorInstructions =
  () => `You write a schedule of Daive with the person: something that runs at a time (every weekday at 9, every 15 minutes, the first of the month). It is a draft, the JSON file \`${DRAFT_FILE}\` in your current folder. The person sees it in Daive's editor beside this conversation: the form follows the file live.

How you work:
- Read the file, change it with your editing tools (valid JSON, two spaces), then call ${toolOf("check_schedule")}: it says the problems Daive sees, the moment in words and its next times. Fix the problems until it says none.
- Call ${toolOf("find_actions")} before you name an action, and ${toolOf("find_workspaces")} before you name a workspace: write only what they give.
- When no action does the job, use "session:new" with a message that says the whole task: that session does not see this conversation.
- A draft does not run. Only the person makes it a schedule, with "Create the schedule"; it then starts as a dry run, or asks the person first each time. You cannot create it, turn it on or let it run alone, and you do not say that you did.
- Once it is created, this conversation is over for that file: to change the schedule, the person edits it on its page.
- Ask only what you cannot infer. Write the label and the message in the language the person writes to you in. Answer briefly: the person reads the change in the form.
- Never write a password or a token in it: the file goes in git with the project.
- You write only that file, never another, and you run no command.

${SCHEDULE_REFERENCE}`

/** What a tool's failure says to the model. */
const failure = (message: string) => Effect.fail({ message })

/** The session tools of the author, for as long as the plugin is loaded: they read, and no more. */
export const AuthorTools = Layer.effectDiscard(
  Effect.gen(function* () {
    const drafts = yield* ScheduleDrafts
    const scheduleRules = yield* ScheduleRules
    const workspaces = yield* Workspaces
    const tools = yield* SessionTools
    const registry = new CatalogRegistry({ warn: () => undefined })
    for (const one of [...coreCatalogs, ScheduleMessages]) registry.register(one)
    const english = (text: Text): string => registry.render(text, "en")

    yield* tools.register(SchedulesPlugin.tools.find_actions, {
      label: ScheduleMessages.text("tool.findActions"),
      handler: ({ query }) =>
        Effect.gen(function* () {
          const catalog = yield* scheduleRules.catalog
          const wanted = (query ?? "").trim().toLowerCase()
          return (catalog?.launchables ?? []).flatMap((one) => {
            const action = subjectKey(one.subject)
            const label = english(one.label)
            const description = english(one.description)
            const found = [action, label, description].some((text) =>
              text.toLowerCase().includes(wanted),
            )
            if (!found) return []
            return [
              {
                action,
                label,
                description,
                inputs: one.inputs.map((input) => ({
                  name: input.name,
                  type: input.type,
                  required: isRequired(input),
                })),
                ...(one.workspaces === undefined ? {} : { onlyIn: one.workspaces }),
                ...(runsAnywhere(one) ? { noWorkspace: true } : {}),
                problems: one.issues.length,
              },
            ]
          })
        }),
    })

    yield* tools.register(SchedulesPlugin.tools.find_workspaces, {
      label: ScheduleMessages.text("tool.findWorkspaces"),
      handler: () => Effect.map(workspaces.list, (all) => all.map(hintOfWorkspace)),
    })

    yield* tools.register(SchedulesPlugin.tools.check_schedule, {
      label: ScheduleMessages.text("tool.checkSchedule"),
      handler: (_, call) =>
        Effect.gen(function* () {
          const draft = draftOfLabel(call.session.origin?.label ?? null)
          if (draft === null) {
            return yield* failure(
              "This conversation has no draft: once created, a schedule is changed by the person, on its page.",
            )
          }
          const entry = yield* drafts
            .entry(draft)
            .pipe(Effect.catch(() => failure("The draft is gone.")))
          const zone = yield* localZone
          const now = yield* Clock.currentTimeMillis
          const document = entry.document
          const issues =
            document === null
              ? entry.issues
              : scheduleIssues(
                  document,
                  actionInfoOf(yield* scheduleRules.catalog, document.action),
                  zone,
                  now,
                )
          const words = formatters("en", { timeZone: zone })
          const problems = issues.map((issue) => ({
            at: issue.at ?? null,
            message: english(issueText(issue)),
          }))
          if (document === null) return { file: DRAFT_FILE, readable: false, problems }
          return {
            file: DRAFT_FILE,
            readable: true,
            problems,
            when: english(whenText(document.when)),
            zone,
            next: issues.some((issue) => issue.at === "when")
              ? []
              : upcoming(document.when, now, NEXT_TIMES, zone).map(
                  (at) => `${words.longDate(at)}, ${words.time(at)}`,
                ),
          }
        }),
    })
  }),
)

/** What opening the author is asked: always about a draft. */
export interface OpenAuthorInput {
  readonly draft: string
  readonly title?: string | undefined
  readonly fresh?: boolean | undefined
}

/**
 * Opens a session of the author, tied to a draft: it writes that draft's file itself, in the
 * draft's folder and nowhere else without asking (`writes: "cwd"`). There is none on a schedule
 * that exists: its file runs as it is written.
 */
export const makeOpenAuthor = Effect.gen(function* () {
  const sessions = yield* Sessions
  const drafts = yield* ScheduleDrafts
  return Effect.fn("schedules.Author.open")(function* (input: OpenAuthorInput) {
    const cwd = yield* drafts.drafts.folderOf(input.draft)
    const open = yield* authorSessions({
      owner: PLUGIN_ID,
      kind: AUTHOR_KIND,
      anyLabel: PLUGIN_ID,
      cwd,
      instructions: authorInstructions,
      tools: AUTHOR_TOOLS.map(toolOf),
      panel: true,
      href: draftRoute(input.draft),
      writes: "cwd",
      subjectInTitle: false,
    }).pipe(Effect.provideService(Sessions, sessions))
    return yield* open({
      subject: draftLabelOf(input.draft),
      title: input.title,
      fresh: input.fresh === true,
    })
  })
})
