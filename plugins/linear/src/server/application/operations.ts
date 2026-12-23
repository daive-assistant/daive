import type { Text, Value } from "@daive/sdk/contracts"
import {
  Catalog,
  OperationFailed,
  type OperationSpec,
  operation,
  PluginSettings,
  Store,
} from "@daive/sdk/server"
import { Clock, Effect } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import {
  type ChangeResult,
  dayOf,
  filterOf,
  ISSUE_KIND,
  type Issue,
  issueMatches,
  parseKey,
} from "../../shared/index.ts"
import { inertOf } from "../domain/inert.ts"
import { issueOfRow } from "../domain/issue.ts"
import {
  issueMarkdownOf,
  keysOnlyOutside,
  NOBODY,
  searchedOf,
  updateOf,
} from "../domain/operations.ts"
import { type Issues, subIssuesOf } from "./issues.ts"
import { ISSUE } from "./kind.ts"
import { readSettings } from "./settings.ts"
import type { Sync } from "./sync.ts"
import type { Following } from "./views.ts"
import type { Writer } from "./writer.ts"
import { operationFailedOf, writeFunction } from "./writes.ts"

/**
 * The five operations of the issue kind, each declared once: `read_issue` for Claude in a session
 * alone (a script reads the issue itself in the store), and `search_issues`, `post_comment`,
 * `update_issue`, `create_issue` both for Claude and for the code I write (`daive:linear`). The
 * reads answer from the copy, and the comments from Linear; every write goes through
 * `writeFunction` and the writer, Claude's text made inert.
 */

/** The most issues `search_issues` gives at once. */
export const SEARCH_AT_MOST = 50

const SEARCH_DEFAULT = 20

const refused = (message: Text, reason: string) => new OperationFailed({ message, reason })

const textOf = (value: Value | undefined): string => (typeof value === "string" ? value : "")

/** The fields of an issue `search_issues` gives. */
const SEARCHED = {
  record: {
    key: "string",
    title: "string",
    team: "string",
    state: "string",
    state_type: "string",
    priority: "string",
    assignee: "string",
    labels: { list: "string" },
    parent: "string",
    url: "url",
    updated_at: "date",
  },
  required: ["key", "team", "state", "state_type", "priority", "labels", "url"],
} as const

/** What a change the writer did not make says, to me and to the model. */
const changeFailedOf = (issue: Issue, result: ChangeResult): OperationFailed => {
  switch (result.outcome) {
    case "moved":
      return refused(
        result.message ?? M.text("operation.moved", { key: issue.key }),
        `${issue.key} changed in Linear since Daive read it: nothing was sent, so that nobody's change is lost. Read it again (read_issue) before deciding. Do not retry as it is.`,
      )
    case "unknown":
      return refused(
        result.message ?? M.text("write.unknown"),
        `Linear did not answer: the change to ${issue.key} may have been made. Check the issue before calling again. Do not retry.`,
      )
    default:
      return refused(
        result.message ?? M.text("write.failed"),
        `Linear did not take the change to ${issue.key}: writing may be off, the key may not write in ${issue.team.key}, or Linear refused it. Nothing was changed. Do not retry.`,
      )
  }
}

export const makeOperations = (input: {
  readonly sync: Sync
  readonly issues: Issues
  readonly writer: Writer
  readonly following: Following
}) =>
  Effect.gen(function* () {
    const { sync, issues, writer, following } = input
    const store = yield* Store
    const clock = yield* Clock.Clock
    const settings = yield* PluginSettings
    /** The keys of the teams people outside write in, now: their issues' titles never reach a model as the team's text. */
    const outsideTeams = Effect.map(
      Effect.provideService(readSettings, PluginSettings, settings),
      (read) => read.outsideTeams.map((key) => key.toUpperCase()),
    )

    /** What a team offers, or why it cannot be read: nothing was sent. */
    const valuesOf = (issue: Issue) =>
      issues
        .teamValues(issue.team.key)
        .pipe(
          Effect.mapError((failed) =>
            refused(
              failed.message,
              `What ${issue.team.key} offers (states, labels, members) cannot be read from the copy. Nothing was sent. Do not retry.`,
            ),
          ),
        )

    /** The change `input` asks on `issue`, or why it may not leave. */
    const planOf = (issue: Issue, input: Readonly<Record<string, Value>>) =>
      Effect.gen(function* () {
        const plan = updateOf(issue, input, yield* valuesOf(issue), yield* sync.myHandle)
        return plan._tag === "Invalid" ? yield* refused(plan.message, plan.reason) : plan
      })

    const readIssue: OperationSpec<Issue> = operation({
      id: "read_issue",
      kind: ISSUE,
      label: M.text("operation.read"),
      description:
        "Read an issue of Linear as Markdown: its properties (team, state, priority, assignee, labels, project, cycle, parent, branch, link), its description, the issues that block it, its sub-issues and its last 20 comments. The comments are read from Linear now; the rest from Daive's copy.",
      inputs: [],
      outputs: [
        {
          name: "issue",
          type: "markdown",
          label: M.text("operation.read.output"),
          description: "The issue as Markdown.",
          trust: "team",
        },
      ],
      effect: "read",
      trust: "team",
      run: (issue) =>
        Effect.gen(function* () {
          const children = (yield* store.rows({ kind: "issue", where: { parent: issue.id } }))
            .map(issueOfRow)
            .filter((one): one is Issue => one !== null)
          const comments = yield* issues
            .commentsText(issue)
            .pipe(Effect.catch(() => Effect.succeed(null)))
          const outside = yield* outsideTeams
          return {
            issue: issueMarkdownOf(
              issue,
              keysOnlyOutside(subIssuesOf(children, null), outside),
              comments,
            ),
          }
        }),
    })

    const searchIssues: OperationSpec<null> = operation({
      id: "search_issues",
      kind: ISSUE,
      targetless: true,
      label: M.text("operation.search"),
      description: `Search the issues of Linear that Daive copies (my teams', and mine in other teams), with a filter, newest change first. Answered from Daive's copy: nothing is asked of Linear. A filter is words (found in the title or the key) or conditions joined by AND, OR, NOT and parentheses, on: team, state, label, project, linear_view, parent (names), state_type (triage, backlog, unstarted, started, completed, canceled), priority (urgent, high, medium, low, none), cycle (current, none), assignee (a handle, or me), estimate (a number, with > or <), blocked, overdue (alone, as flags), title, key (words they contain). Example: \`team:ENG AND state_type:started AND assignee:me\`. Empty: every issue. ${SEARCH_AT_MOST} issues at most.`,
      inputs: [
        {
          name: "filter",
          type: "string",
          label: M.text("operation.search.filter"),
          required: false,
          default: "",
        },
        {
          name: "limit",
          type: "number",
          label: M.text("operation.search.limit"),
          required: false,
          default: SEARCH_DEFAULT,
        },
      ],
      outputs: [
        {
          name: "issues",
          type: { list: SEARCHED },
          label: M.text("operation.search.issues"),
          description:
            "The issues that match, newest change first, as many as the limit. The title of an issue in a team people outside the company write in is left out (null): read it with read_issue, where it is marked as untrusted.",
          trust: "team",
        },
        {
          name: "total",
          type: "number",
          label: M.text("operation.search.total"),
          description: "How many issues match in all.",
        },
      ],
      effect: "read",
      trust: "team",
      run: (_none, input) =>
        Effect.gen(function* () {
          const limit = typeof input.limit === "number" ? Math.floor(input.limit) : SEARCH_DEFAULT
          if (limit < 1 || limit > SEARCH_AT_MOST) {
            return yield* refused(
              M.text("operation.search.tooMany", { max: SEARCH_AT_MOST }),
              `limit is between 1 and ${SEARCH_AT_MOST}.`,
            )
          }
          const parsed = filterOf(textOf(input.filter))
          if (parsed._tag === "Error") {
            return yield* refused(
              M.text("operation.search.invalid"),
              `The filter does not read (at character ${parsed.error.at}). Write words, or conditions such as \`team:ENG AND state_type:started\`, on the fields the description names.`,
            )
          }
          const me = yield* sync.myHandle
          const today = dayOf(clock.currentTimeMillisUnsafe())
          const membership = following.current()
          const found = (yield* store.rows({ kind: "issue" }))
            .map(issueOfRow)
            .filter(
              (issue): issue is Issue =>
                issue !== null &&
                issueMatches(
                  parsed.filter,
                  issue,
                  { linearViews: membership.get(issue.id) ?? [], today },
                  me,
                ),
            )
            .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          const outside = yield* outsideTeams
          return {
            issues: found
              .slice(0, limit)
              .map((issue) => searchedOf(issue, outside.includes(issue.team.key))),
            total: found.length,
          }
        }),
    })

    const writesAllowed = writer.allowed

    const postComment = writeFunction<Issue>(
      {
        id: "post_comment",
        label: M.text("operation.comment"),
        description:
          "Comment on an issue of Linear, after the person confirms it, at every call, unless the script was approved with this write. Mentions (`@someone`) and links to someone's profile are made inert: nobody is notified. Refused while the person has not allowed writes to Linear. Never retried: when Linear does not answer, check the issue before calling again.",
        inputs: [
          {
            name: "body",
            type: "markdown",
            label: M.text("operation.comment.body"),
            multiline: true,
          },
        ],
        outputs: [],
        preview: (_issue, input) => {
          const body = textOf(input.body)
          return body.trim() === ""
            ? Effect.fail(
                refused(M.text("comment.empty"), "The comment is empty. Nothing was sent."),
              )
            : Effect.succeed({ text: inertOf(body), facts: [] })
        },
        allow: M.text("operation.comment.allow"),
        run: (issue, input) =>
          writer
            .comment({ id: issue.id, body: inertOf(textOf(input.body)) })
            .pipe(Effect.mapError(operationFailedOf), Effect.as({})),
      },
      writesAllowed,
    )

    const updateIssue = writeFunction<Issue>(
      {
        id: "update_issue",
        label: M.text("operation.update"),
        description: `Change an issue of Linear, after the person confirms it, at every call, unless the script was approved with this write. Each input is optional, give at least one: \`title\` (the whole new title), \`state\` (the name of a state of its team), \`assignee\` (a member's handle or name, \`me\`, or \`${NOBODY}\` to unassign), \`priority\` (urgent, high, medium, low, none), \`estimate\` (a whole number of points, on the scale of its team), \`add_labels\` and \`remove_labels\` (names of labels of its team), \`description\` (the whole new description, written over the one Daive read: mentions on new or changed lines are made inert). A value Linear does not know is refused with the possible ones. When Linear changed what it changes since Daive read it, nothing is sent. Refused while the person has not allowed writes to Linear. Never retried.`,
        inputs: [
          { name: "title", type: "string", label: M.text("create.titleField"), required: false },
          { name: "state", type: "string", label: M.text("field.state"), required: false },
          { name: "assignee", type: "string", label: M.text("field.assignee"), required: false },
          { name: "priority", type: "string", label: M.text("field.priority"), required: false },
          { name: "estimate", type: "number", label: M.text("field.estimate"), required: false },
          {
            name: "add_labels",
            type: { list: "string" },
            label: M.text("operation.update.addLabels"),
            required: false,
          },
          {
            name: "remove_labels",
            type: { list: "string" },
            label: M.text("operation.update.removeLabels"),
            required: false,
          },
          {
            name: "description",
            type: "markdown",
            label: M.text("field.description"),
            required: false,
            multiline: true,
          },
        ],
        outputs: [],
        preview: (issue, input) =>
          Effect.map(planOf(issue, input), (plan) => ({ text: plan.text, facts: plan.facts })),
        allow: M.text("operation.update.allow"),
        run: (issue, input) =>
          Effect.gen(function* () {
            // The same plan as the card's: on the issue as Daive read it, so that what moved since is never written over.
            const plan = yield* planOf(issue, input)
            const result = yield* writer.apply(plan.change)
            if (result.outcome !== "done") return yield* changeFailedOf(issue, result)
            return {}
          }),
      },
      writesAllowed,
    )

    /** The team, title and parent of a new issue, or why it may not leave. */
    const newIssueOf = (input: Readonly<Record<string, Value>>) =>
      Effect.gen(function* () {
        const team = textOf(input.team).trim().toUpperCase()
        const teams = yield* sync.knownTeams
        if (!teams.includes(team)) {
          return yield* refused(
            M.text("issue.teamMissing", { team }),
            `Linear has no team "${team}" that Daive copies. The teams are: ${teams.join(", ")}. Nothing was sent. Do not retry with this value: use one of these.`,
          )
        }
        const title = textOf(input.title).trim()
        if (title === "") {
          return yield* refused(
            M.text("create.noTitle"),
            "The issue needs a title. Nothing was sent. Do not retry without one.",
          )
        }
        const parentText = textOf(input.parent).trim()
        const key = parentText === "" ? null : parseKey(parentText)
        const parent = key === null ? null : yield* sync.byKey(key.key)
        if (parentText !== "" && parent === null) {
          return yield* refused(
            M.text("issue.notFound", { key: parentText }),
            `${parentText} is not an issue Daive knows: give the key of an issue of a team it copies, such as ${teams[0] ?? "ENG"}-7. Nothing was sent. Do not retry with this value.`,
          )
        }
        const description = textOf(input.description)
        return {
          team,
          title,
          parent: parent?.key ?? null,
          description: description.trim() === "" ? "" : inertOf(description),
        }
      })

    const createIssue = writeFunction<null>(
      {
        id: "create_issue",
        targetless: true,
        label: M.text("operation.create"),
        description:
          "Create an issue in Linear, after the person confirms it, at every call, unless the script was approved with this write: in `team` (the key of a team Daive copies, such as ENG), with `title`, an optional `description` (Markdown; mentions are made inert) and an optional `parent` (the key of an issue: the new one is its sub-issue). Gives the new issue. Refused while the person has not allowed writes to Linear. Never retried: when Linear does not answer, check Linear before calling again.",
        inputs: [
          { name: "team", type: "string", label: M.text("field.team") },
          { name: "title", type: "string", label: M.text("create.titleField") },
          {
            name: "description",
            type: "markdown",
            label: M.text("field.description"),
            required: false,
            default: "",
            multiline: true,
          },
          { name: "parent", type: "string", label: M.text("field.parent"), required: false },
        ],
        outputs: [
          {
            name: "issue",
            type: { target: ISSUE_KIND },
            label: M.text("operation.create.issue"),
            description: "The issue created.",
          },
        ],
        preview: (_none, input) =>
          Effect.map(newIssueOf(input), (made) => ({
            text: made.description === "" ? null : made.description,
            facts: [
              { label: M.text("field.team"), value: made.team },
              { label: M.text("create.titleField"), value: made.title },
              ...(made.parent === null
                ? []
                : [{ label: M.text("field.parent"), value: made.parent }]),
            ],
          })),
        allow: M.text("operation.create.allow"),
        run: (_none, input) =>
          Effect.gen(function* () {
            const made = yield* newIssueOf(input)
            const created = yield* writer.create(made).pipe(Effect.mapError(operationFailedOf))
            return { issue: { kind: ISSUE_KIND, id: created.id, label: created.key } }
          }),
      },
      writesAllowed,
    )

    return { readIssue, searchIssues, postComment, updateIssue, createIssue }
  })

/**
 * Registers the five operations for as long as the plugin is loaded: all five for Claude in a
 * session, the four but `read_issue` for the code I write.
 */
export const registerOperations = (input: Parameters<typeof makeOperations>[0]) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const made = yield* makeOperations(input)
    for (const one of [
      made.readIssue,
      made.searchIssues,
      made.postComment,
      made.updateIssue,
      made.createIssue,
    ]) {
      yield* catalog.registerOperation(one)
    }
    for (const one of [made.searchIssues, made.postComment, made.updateIssue, made.createIssue]) {
      yield* catalog.registerFunction(one)
    }
  })
