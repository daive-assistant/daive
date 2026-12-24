import { draftLabelOf, draftOfLabel, type Refused } from "@daive/sdk/contracts"
import {
  authorSessions,
  Catalog,
  Redactor,
  Sessions,
  SessionTools,
  Workspaces,
} from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import { AUTHOR_TOOLS, KnowledgePlugin, PLUGIN_ID } from "../../../shared/index.ts"
import type { Base } from "../../ports.ts"
import { AUTHOR_KIND, DRAFT_FILE, type OntologyDrafts } from "./drafts.ts"
import type { English } from "./english.ts"
import { catalogNow } from "./keepers.ts"
import { authorInstructions } from "./reference.ts"
import { titleOf, trustOf } from "./targets.ts"
import { answer } from "./words.ts"

/** The editor of the ontology with Claude beside it. */
const HREF = `/p/${PLUGIN_ID}/ontology?claude=1`
/** How many titles of each kind the author sees. */
const TITLES = 8

/** « Create with Claude »: a session that writes the draft's file, with two tools that only read. */
export interface OntologyAuthor {
  readonly open: (input: {
    readonly draft: string
    readonly title?: string | undefined
    readonly fresh?: boolean | undefined
  }) => Effect.Effect<{ readonly session: string }, Refused>
}

export const makeAuthor = (parts: {
  readonly drafts: OntologyDrafts
  readonly base: Base
  readonly english: English
}): Effect.Effect<
  OntologyAuthor,
  never,
  Catalog | Redactor | Scope.Scope | Sessions | SessionTools | Workspaces
> =>
  Effect.gen(function* () {
    const { drafts, base, english } = parts
    const catalog = yield* Catalog
    const redactor = yield* Redactor
    const sessions = yield* Sessions
    const tools = yield* SessionTools
    const workspaces = yield* Workspaces
    const { check_ontology, list_kinds } = KnowledgePlugin.tools

    yield* tools.register(check_ontology, {
      label: M.text("tool.check_ontology"),
      handler: (_, { session }) =>
        Effect.gen(function* () {
          const { origin } = session
          const draft =
            origin?.plugin === PLUGIN_ID && origin.kind === AUTHOR_KIND
              ? draftOfLabel(origin.label)
              : null
          if (draft === null) {
            return yield* Effect.fail({
              message: "This conversation writes no ontology: there is nothing to check.",
            })
          }
          const { document, issues } = yield* Effect.mapError(drafts.read(draft), () => ({
            message: "The draft is gone: the person saved it, or threw it away.",
          }))
          const preview =
            document === null || issues.length > 0 ? null : yield* base.preview(document, [])
          return {
            file: DRAFT_FILE,
            readable: document !== null,
            problems: english.issues(issues),
            ...(preview === null || preview.unread || preview.misfits.length === 0
              ? {}
              : {
                  noLongerFits: preview.misfits.map(({ name, count, issue }) => ({
                    name,
                    count,
                    why: english.issues([issue])[0],
                  })),
                }),
          }
        }),
    })

    yield* tools.register(list_kinds, {
      trust: "team",
      label: M.text("tool.list_kinds"),
      handler: (_, call) =>
        Effect.gen(function* () {
          const kinds =
            (yield* Effect.provideService(catalogNow, Catalog, catalog))?.targetKinds ?? []
          const found = yield* Effect.forEach(kinds, (info) =>
            Effect.map(catalog.targets(info.kind), (targets) => {
              const shown = targets.slice(0, TITLES)
              return {
                line: JSON.stringify({
                  kind: info.kind,
                  is: english.say(info.label),
                  count: targets.length,
                  some: shown.map(titleOf),
                }),
                outside: shown.some((one) => trustOf(info, one) === "outside"),
              }
            }),
          )
          const folders = (yield* workspaces.list).map(({ name }) => name)
          return yield* answer(
            `${found.length} kinds, by their whole names. The person's folders: ${folders.join(", ") || "none"}.`,
            yield* redactor.scrub(found.map(({ line }) => line).join("\n")),
            found.some(({ outside }) => outside) ? "outside" : "team",
            call,
          )
        }),
    })

    return {
      open: Effect.fn("knowledge.OntologyAuthor.open")(function* ({ draft, title, fresh }) {
        const start = yield* authorSessions({
          owner: PLUGIN_ID,
          kind: AUTHOR_KIND,
          anyLabel: AUTHOR_KIND,
          cwd: yield* drafts.folderOf(draft),
          instructions: authorInstructions,
          tools: AUTHOR_TOOLS.map((name) => KnowledgePlugin.tools[name].fullName),
          panel: true,
          href: HREF,
          writes: "cwd",
          subjectInTitle: false,
        }).pipe(Effect.provideService(Sessions, sessions))
        return yield* start({ subject: draftLabelOf(draft), title, fresh })
      }),
    }
  })
