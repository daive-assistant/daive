import {
  CORE_SOURCE,
  draftLabelOf,
  draftOfLabel,
  followKey,
  type Refused,
  SPACE_AUTHOR_KIND,
  SPACE_LIMITS,
  type SpaceFollow,
  type TargetRef,
  targetKey,
} from "@daive/sdk/contracts"
import { authorSessions, Sessions, sessionTool } from "@daive/sdk/server"
import { Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { Catalog, Links } from "../../catalog/index.ts"
import { englishReader, foundActions } from "../../runs/index.ts"
import { ToolRegistry } from "../../sessions/index.ts"
import { Workspaces } from "../../workspaces/index.ts"
import { authorInstructions, FOLLOWS_AT_MOST, foundFollows } from "../domain/author.ts"
import { problemsOf } from "../domain/draft.ts"
import { SPACE_DRAFT_FILE, SpaceDrafts } from "./SpaceDrafts.ts"
import { Spaces } from "./Spaces.ts"

const FOLLOWS = "find_follows"
const ACTIONS = "find_space_actions"
const CHECK = "check_space"
/** A tool of the author by its full name, as the model sees it after `mcp__daive__`. */
const full = (name: string) => `${CORE_SOURCE}_${name}`

/** How long a preview stays still before it is read, and how long it is waited for. */
const STILL = "1 second"
const WAITED = "10 seconds"

/** Whoever wrote it is outside: Claude gets its reference, never its words. */
const OUTSIDE = "(written by people outside)"

/**
 * "Create with Claude" for a space: a session that writes the draft of a space beside the
 * assistant, with three tools that only read (what a space can follow, the actions Buddy could
 * launch, what the draft would bring). It makes no space and lets nothing start alone: I do.
 */
export class SpaceAuthor extends Context.Service<
  SpaceAuthor,
  {
    readonly open: (input: {
      readonly draft: string
      readonly title?: string | undefined
      readonly fresh?: boolean | undefined
    }) => Effect.Effect<{ readonly session: string }, Refused>
  }
>()("@daive/core/server/spaces/SpaceAuthor") {
  static readonly layer = Layer.effect(
    SpaceAuthor,
    Effect.gen(function* () {
      const sessions = yield* Sessions
      const drafts = yield* SpaceDrafts
      const spaces = yield* Spaces
      const catalog = yield* Catalog
      const links = yield* Links
      const workspaces = yield* Workspaces
      const registry = yield* ToolRegistry
      const english = englishReader()
      const snapshot = Effect.map(Stream.runHead(catalog.snapshot), Option.getOrNull)

      /** Whether people outside wrote `ref`: Claude then reads neither its title nor who has it. */
      const isOutside = (ref: TargetRef) =>
        Effect.map(links.published(ref), (now) => now?.outside === true)

      yield* registry.register(
        CORE_SOURCE,
        sessionTool({
          name: FOLLOWS,
          description: `Lists what a space can follow: the groups (projects, repositories) and the views of each kind of target, and the target a reference or an address names (ENG-31, team/api!42). Each comes with the JSON to put in "follows". ${FOLLOWS_AT_MOST} at most: narrow with "query". Reads only.`,
          parameters: Schema.Struct({
            query: Schema.optionalKey(
              Schema.String.annotate({
                description: "Words of its name, or the reference or address of one target.",
              }),
            ),
          }),
          handler: ({ query }) =>
            Effect.gen(function* () {
              const named = query === undefined ? [] : yield* catalog.parse(query.trim())
              const targets = yield* Effect.forEach(named, (one) =>
                Effect.map(isOutside(one.ref), (outside) =>
                  outside ? { ...one, title: OUTSIDE } : one,
                ),
              )
              const kinds = (yield* snapshot)?.targetKinds ?? []
              return foundFollows(kinds, targets, query, english.englishOf)
            }),
        }),
      )
      yield* registry.register(
        CORE_SOURCE,
        sessionTool({
          name: ACTIONS,
          description:
            'Lists the actions of the person that Buddy, the conversation of a space, could launch there. "action" is the name to put in "suggested". Reads only: nothing is launched nor allowed.',
          parameters: Schema.Struct({ query: Schema.optionalKey(Schema.String) }),
          handler: ({ query }) =>
            Effect.map(snapshot, (now) => foundActions(now?.launchables ?? [], query, english)),
        }),
      )
      yield* registry.register(
        CORE_SOURCE,
        sessionTool({
          name: CHECK,
          description:
            'Checks the space you write and reads what it would hold now: its problems, how many targets each thing it follows brings ("gone": nothing is offered under that id), the targets, the workspaces they touch, and the groups worth following beside them ("suggested", followed only "linked"). Reads only.',
          parameters: Schema.Struct({}),
          handler: (_, call) =>
            Effect.gen(function* () {
              const { origin } = call.session
              const draft =
                origin?.plugin === CORE_SOURCE && origin.kind === SPACE_AUTHOR_KIND
                  ? draftOfLabel(origin.label)
                  : null
              const entry =
                draft === null ? null : yield* Effect.orElseSucceed(drafts.entry(draft), () => null)
              if (entry === null) {
                return yield* Effect.fail({
                  message:
                    "This conversation has no draft of a space left: there is nothing to check.",
                })
              }
              const { document, problem } = entry
              if (document === null) {
                return {
                  file: SPACE_DRAFT_FILE,
                  problems: problem === null ? [] : [english.englishOf(problem)],
                }
              }
              const problems = problemsOf(document).map(english.englishOf)
              const known = new Set(
                ((yield* snapshot)?.launchables ?? []).map(
                  ({ subject }) => `${subject.kind}:${subject.name}`,
                ),
              )
              for (const action of document.suggested) {
                if (!known.has(action)) problems.push(`There is no action ${action}.`)
              }
              const read = { file: SPACE_DRAFT_FILE, problems }
              if (document.follows.length > SPACE_LIMITS.follows) return read
              const preview = yield* spaces.preview(document.follows).pipe(
                Stream.debounce(STILL),
                Stream.runHead,
                Effect.timeoutOption(WAITED),
                Effect.map(Option.flatten),
                Effect.mapError(({ message }) => ({ message: english.englishOf(message) })),
              )
              if (Option.isNone(preview))
                return { ...read, reading: "Still being read: check again." }
              const { follows, targets, total, suggested } = preview.value
              const labels = new Map(
                document.follows.map((follow: SpaceFollow) => [followKey(follow), follow.label]),
              )
              const places = yield* workspaces.list
              return {
                ...read,
                follows: follows.map(({ key, targets, gone }) => ({
                  label: labels.get(key) ?? key,
                  targets,
                  ...(gone ? { gone } : {}),
                })),
                total,
                targets: yield* Effect.forEach(targets, ({ target, linkedTo }) =>
                  Effect.map(isOutside(target.ref), (outside) => ({
                    target: target.label,
                    title: outside ? OUTSIDE : target.title,
                    ...(target.who === undefined || outside ? {} : { who: target.who }),
                    ...(linkedTo.length === 0
                      ? {}
                      : {
                          linkedTo: linkedTo.map(
                            ({ key }) =>
                              targets.find((one) => targetKey(one.target.ref) === key)?.target
                                .label ?? key,
                          ),
                        }),
                  })),
                ),
                workspaces: preview.value.workspaces.flatMap(
                  (id) => places.find((one) => one.id === id)?.name ?? [],
                ),
                suggested: suggested.map((one) => ({ _tag: "Group", ...one, only: "linked" })),
              }
            }),
        }),
      )

      return SpaceAuthor.of({
        open: Effect.fn("spaces.SpaceAuthor.open")(function* ({ draft, title, fresh }) {
          const start = yield* authorSessions({
            owner: CORE_SOURCE,
            kind: SPACE_AUTHOR_KIND,
            anyLabel: SPACE_AUTHOR_KIND,
            cwd: yield* drafts.folderOf(draft),
            instructions: authorInstructions({
              file: SPACE_DRAFT_FILE,
              follows: full(FOLLOWS),
              actions: full(ACTIONS),
              check: full(CHECK),
            }),
            tools: [FOLLOWS, ACTIONS, CHECK].map(full),
            panel: true,
            href: `/focus/drafts/${draft}`,
            writes: "cwd",
            subjectInTitle: false,
          }).pipe(Effect.provideService(Sessions, sessions))
          return yield* start({ subject: draftLabelOf(draft), title, fresh })
        }),
      })
    }),
  )
}
