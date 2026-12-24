import { defineWebPlugin, type PaletteItem } from "@daive/sdk/web"
import { Effect } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { Library } from "lucide-react"
import { KnowledgeMessages } from "../messages.ts"
import { KnowledgePlugin, PLUGIN_ID } from "../shared/index.ts"
import { homeAtom, KnowledgeClient } from "./data/knowledge.ts"
import { NO_QUERY, thingRoute } from "./model/addresses.ts"
import { attentionOf } from "./model/home.ts"
import { HomePage } from "./pages/HomePage.tsx"
import { NewThingPage } from "./pages/NewThingPage.tsx"
import { OntologyPage } from "./pages/OntologyPage.tsx"
import { ThingPage } from "./pages/ThingPage.tsx"
import { ThingsPage } from "./pages/ThingsPage.tsx"

/** As many as fit under the others in the palette. */
const PALETTE_MAX = 8

/** The things of the base under what I type, one atom per query. */
const searchThings = Atom.family((query: string) =>
  KnowledgeClient.runtime.atom((get) => {
    const home = get(homeAtom)
    // A base that is not there finds nothing: the palette has the others to say.
    const isThere = AsyncResult.isSuccess(home) && home.value.state._tag === "Connected"
    return Effect.gen(function* () {
      if (!isThere) return []
      const client = yield* KnowledgeClient
      const { things } = yield* client("ListThings", { ...NO_QUERY, words: query, after: 0 })
      return things.slice(0, PALETTE_MAX).map(
        (thing): PaletteItem => ({
          key: thing.id,
          title: thing.title,
          meta: thing.label ?? thing.type,
          icon: Library,
          href: thingRoute(thing.id),
          // Found by its meaning: its title may hold none of the words I typed.
          keywords: [query, thing.type, thing.summary ?? ""],
        }),
      )
    })
  }),
)

/** How many things wait for me: what contradicts, what does not fit, what is suggested. */
const waitingAtom = Atom.make((get) => {
  const home = get(homeAtom)
  if (!AsyncResult.isSuccess(home) || home.value.state._tag !== "Connected") return null
  const count = attentionOf(home.value).reduce((sum, one) => sum + one.count, 0)
  return count === 0 ? null : { count, tone: "waiting" as const }
})

export default defineWebPlugin(KnowledgePlugin, {
  pages: [
    { path: "/", component: HomePage, title: KnowledgeMessages.text("title") },
    { path: "/things", component: ThingsPage, title: KnowledgeMessages.text("list.title") },
    { path: "/t/:id", component: ThingPage, title: KnowledgeMessages.text("title") },
    { path: "/new", component: NewThingPage, title: KnowledgeMessages.text("new.title") },
    {
      path: "/ontology",
      component: OntologyPage,
      title: KnowledgeMessages.text("ontology.title"),
      layout: "fill",
    },
  ],
  navigation: [
    {
      label: KnowledgeMessages.text("title"),
      icon: Library,
      order: 20,
      path: "/",
      badge: waitingAtom,
    },
  ],
  palette: [
    {
      id: `${PLUGIN_ID}.things`,
      group: KnowledgeMessages.text("title"),
      icon: Library,
      minQuery: 2,
      search: searchThings,
    },
  ],
})
