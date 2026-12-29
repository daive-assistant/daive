import { SessionSkills } from "@daive/sdk/server"
import { Effect } from "effect"
import type { RpcGroup } from "effect/rpc"
import type { KnowledgeRpcs } from "../../../shared/index.ts"
import type { Base, OntologyFile } from "../../ports.ts"
import { makeAuthor } from "./author.ts"
import { registerCraft } from "./craft.ts"
import { makeOntologyDrafts } from "./drafts.ts"
import { makeEnglish } from "./english.ts"
import { makeFeed } from "./feeding.ts"
import { makeInbox } from "./inbox.ts"
import { registerKeepingTools } from "./keepingTools.ts"
import { registerReadingTools } from "./readingTools.ts"
import { makeSuggestions } from "./suggestions.ts"
import { registerWriteTool } from "./writeTool.ts"

/** The handlers of the agent's calls: the rest of the group is the graph's. */
type Handlers = Pick<
  RpcGroup.HandlersFrom<RpcGroup.Rpcs<typeof KnowledgeRpcs>>,
  | "WatchDrafts"
  | "CreateDraft"
  | "WatchDraft"
  | "WriteDraft"
  | "DiscardDraft"
  | "OpenAuthor"
  | "DismissSuggestion"
  | "SkipItem"
  | "SaveFeeding"
>

/** The folder of the skill, beside `src`. */
const SKILL_FOLDER = "claude"

/**
 * Claude's side of the plugin, for as long as it is loaded: the tools, the skill and the craft
 * registered, what arrives followed and the base fed; and what the pages ask of it.
 */
export const makeAgentSide = (graph: { readonly file: OntologyFile; readonly base: Base }) =>
  Effect.gen(function* () {
    const { file, base } = graph
    const english = makeEnglish()
    const inbox = yield* makeInbox(file)
    const suggestions = yield* makeSuggestions
    const feeding = yield* makeFeed({ english, inbox })
    const drafts = yield* makeOntologyDrafts
    const author = yield* makeAuthor({ drafts, base, english })
    yield* registerReadingTools({ file, base, inbox, feeding, english })
    yield* registerKeepingTools({ file, base, inbox, suggestions, feeding, english })
    yield* registerWriteTool({ file, base, inbox, english })
    yield* registerCraft({ file, base, english })
    yield* (yield* SessionSkills).register(SKILL_FOLDER)

    return {
      handlers: {
        WatchDrafts: () => drafts.changes,
        CreateDraft: ({ id, document }) =>
          Effect.flatMap(file.now, ({ digest }) => drafts.create(id, document, digest)),
        WatchDraft: ({ id }) => drafts.watch(id),
        WriteDraft: ({ id, document, base: read }) => drafts.write(id, document, read),
        DiscardDraft: ({ id }) => drafts.discard(id),
        OpenAuthor: author.open,
        DismissSuggestion: ({ id }) => suggestions.dismiss(id),
        SkipItem: ({ id }) => inbox.skip(id),
        SaveFeeding: ({ feeding: next }) => feeding.save(next),
      } satisfies Handlers,
      suggestions: { now: suggestions.now, changes: suggestions.changes },
      inbox: { now: inbox.now, changes: inbox.changes },
      feeding: { now: feeding.now, changes: feeding.changes },
      /** The ontology was saved from the draft `id` (`null`: from none): the draft goes. */
      afterSave: drafts.afterSave,
    }
  })
