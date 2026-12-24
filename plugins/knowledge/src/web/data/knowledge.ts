import { pluginClient, watchAtom } from "@daive/sdk/web"
import { Effect } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  type Graph,
  KnowledgePlugin,
  LIMITS,
  type OntologyDraft,
  type ThingInput,
} from "../../shared/index.ts"
import type { ThingsQuery } from "../model/addresses.ts"
import type { Draft } from "../model/ontology.ts"

/** The RPCs of the plugin, on its own socket. */
export const KnowledgeClient = pluginClient(KnowledgePlugin)

/** The whole home page, followed live; kept while I go from a page to another. */
export const homeAtom = watchAtom(KnowledgeClient, "WatchHome", undefined).pipe(Atom.keepAlive)

/** What the base last took: a list read before it is read again. */
const lastWriteAtom = Atom.make((get): string => {
  const home = get(homeAtom)
  if (!AsyncResult.isSuccess(home)) return ""
  const { state, batches, latest, counts, contradictions, misfits } = home.value
  return JSON.stringify([
    state._tag,
    batches.map((one) => [one.id, one.undone]),
    latest[0]?.proof.at,
    counts,
    contradictions,
    misfits,
  ])
})

// ——— Things ———

const thingsPageAtom = Atom.family((key: string) =>
  KnowledgeClient.runtime.atom((get) => {
    get(lastWriteAtom)
    const payload: ThingsQuery & { readonly after: number } = JSON.parse(key)
    return Effect.gen(function* () {
      const client = yield* KnowledgeClient
      return yield* client("ListThings", payload)
    })
  }),
)

/** The things `query` finds, the first `pages` pages of them: `thingsKeyOf`. */
export const thingsAtom = Atom.family((key: string) =>
  Atom.make((get) => {
    const { query, pages }: { readonly query: ThingsQuery; readonly pages: number } =
      JSON.parse(key)
    const read = Array.from({ length: pages }, (_, page) =>
      get(thingsPageAtom(JSON.stringify({ ...query, after: page * LIMITS.page }))),
    )
    return AsyncResult.map(AsyncResult.all(read), (all) => {
      const seen = new Set<string>()
      return {
        // Something written between two pages moves the next one: a thing shows once.
        things: all.flatMap(({ things }) =>
          things.filter(({ id }) => {
            const isNew = !seen.has(id)
            seen.add(id)
            return isNew
          }),
        ),
        meaning: all[0]?.meaning ?? true,
        total: all.at(-1)?.total ?? 0,
        /** Whether another page holds more: a search gives its best at once, and counts them alone. */
        more: (all.at(-1)?.total ?? 0) > all.length * LIMITS.page,
      }
    })
  }),
)
export const thingsKeyOf = (query: ThingsQuery, pages = 1): string =>
  JSON.stringify({ query, pages })

/** A thing and what is around it, followed live; `null` once it is gone. */
export const thingAtom = Atom.family((id: string) =>
  watchAtom(KnowledgeClient, "WatchThing", { id }),
)

/** What is `steps` from a thing, for the graph: `aroundKeyOf`. */
export const aroundAtom = Atom.family(
  (key: string): Atom.Atom<AsyncResult.AsyncResult<Graph, unknown>> =>
    KnowledgeClient.runtime.atom((get) => {
      get(lastWriteAtom)
      const [id, steps]: readonly [string, 1 | 2] = JSON.parse(key)
      return Effect.gen(function* () {
        const client = yield* KnowledgeClient
        return yield* client("ListAround", { id, steps })
      })
    }),
)
export const aroundKeyOf = (id: string, steps: 1 | 2): string => JSON.stringify([id, steps])

export const saveThingAtom = KnowledgeClient.mutation("SaveThing")
export const removeThingAtom = KnowledgeClient.mutation("RemoveThing")
export const saveRelationAtom = KnowledgeClient.mutation("SaveRelation")
export const removeRelationAtom = KnowledgeClient.mutation("RemoveRelation")
export const addTargetsAtom = KnowledgeClient.mutation("AddTargets")
export const undoAtom = KnowledgeClient.mutation("UndoBatch")

/** What I typed in the form of a thing, kept while I am elsewhere; `null` until I change something. */
export interface ThingForm {
  readonly draft: ThingInput
  /** The write the thing was last changed by as I began; `null` for a new one. */
  readonly from: string | null
}
export const thingFormAtom = Atom.family((_key: string) =>
  Atom.make<ThingForm | null>(null).pipe(Atom.keepAlive),
)

// ——— The ontology ———

/** The id of the draft under way, followed live; `null` without one. */
export const draftIdAtom = watchAtom(KnowledgeClient, "WatchDrafts", undefined)

/** The draft `id` as its editor follows it: its file, or gone. */
export const draftAtom = Atom.family(
  (id: string): Atom.Atom<AsyncResult.AsyncResult<OntologyDraft, unknown>> =>
    watchAtom(KnowledgeClient, "WatchDraft", { id }),
)

/** What the editor of the ontology holds while I am elsewhere, by draft; `null`: nothing of mine. */
export const editorAtom = Atom.family((_id: string) =>
  Atom.make<Draft | null>(null).pipe(Atom.keepAlive),
)

export const previewOntologyAtom = KnowledgeClient.mutation("PreviewOntology")
export const saveOntologyAtom = KnowledgeClient.mutation("SaveOntology")
export const createDraftAtom = KnowledgeClient.mutation("CreateDraft")
export const writeDraftAtom = KnowledgeClient.mutation("WriteDraft")
export const discardDraftAtom = KnowledgeClient.mutation("DiscardDraft")
export const openAuthorAtom = KnowledgeClient.mutation("OpenAuthor")
export const dismissSuggestionAtom = KnowledgeClient.mutation("DismissSuggestion")

// ——— The agent ———

export const skipItemAtom = KnowledgeClient.mutation("SkipItem")
export const saveFeedingAtom = KnowledgeClient.mutation("SaveFeeding")
