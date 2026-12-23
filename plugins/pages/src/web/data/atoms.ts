import { literal } from "@daive/sdk/contracts"
import {
  hrefOf,
  type NavBadge,
  type NavigationEntry,
  type PaletteItem,
  type PluginClient,
  pluginClient,
  type TargetPage,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { LayoutList, Plus } from "lucide-react"
import { PagesMessages } from "../../messages.ts"
import { titleOf } from "../../shared/page.ts"
import { PagesPlugin } from "../../shared/plugin.ts"
import type { PageEntry, PagesRpcs } from "../../shared/rpcs.ts"
import { lookOf } from "../model/look.ts"
import { PATHS, pageRoute } from "../routes.ts"

/** The client of this plugin's RPCs. Its type is written: inferred, it is more than a declaration holds. */
export const PagesClient: PluginClient<RpcGroup.Rpcs<typeof PagesRpcs>> = pluginClient(PagesPlugin)

/** My pages, my templates and my scripts, followed live. */
export const pagesAtom = watchAtom(PagesClient, "WatchPages", undefined).pipe(Atom.keepAlive)
export const draftsAtom = watchAtom(PagesClient, "WatchDrafts", undefined).pipe(Atom.keepAlive)
export const draftAtom = Atom.family((id: string) => watchAtom(PagesClient, "WatchDraft", { id }))

/** The compiled view of the page `name`; the key is `<digest of its code> <name>`. */
export const viewAtom = Atom.family((key: string) => {
  const [digest = "", name = ""] = key.split(" ")
  return PagesClient.query("ListView", { name, digest })
})
/** The same of a draft: `<digest> <id>`. */
export const draftViewAtom = Atom.family((key: string) => {
  const [digest = "", id = ""] = key.split(" ")
  return PagesClient.query("ListDraftView", { id, digest })
})
/** What a target gives a page: `<name> <page's digest> <kind> <id>`. */
export const prefillAtom = Atom.family((key: string) => {
  const [name = "", , kind = "", ...id] = key.split(" ")
  return PagesClient.query("ListPrefill", { name, target: { kind, id: id.join(" ") } })
})

export const savePageAtom = PagesClient.mutation("SavePage")
export const deletePageAtom = PagesClient.mutation("DeletePage")
export const writeDraftAtom = PagesClient.mutation("WriteDraft")
export const editPageAtom = PagesClient.mutation("EditPage")
export const saveDraftAtom = PagesClient.mutation("SaveDraft")
export const discardDraftAtom = PagesClient.mutation("DiscardDraft")
export const openAuthorAtom = PagesClient.mutation("OpenAuthor")
export const createWithClaudeAtom = PagesClient.mutation("CreateWithClaude")

/** My pages as last read; `null` before. */
const knownAtom = Atom.make((get): ReadonlyArray<PageEntry> | null => {
  const result = get(pagesAtom)
  return AsyncResult.isSuccess(result) ? result.value.pages : null
})

/** Those that stand in the menu: read, and on no kind of target. */
export const standalone = (pages: ReadonlyArray<PageEntry>): ReadonlyArray<PageEntry> =>
  pages
    .filter((one) => one.document !== null && one.document.target === undefined)
    .toSorted((a, b) => titleOf(a.name, a.document).localeCompare(titleOf(b.name, b.document)))

/** What waits for me in the list: pages that do not open. */
const listBadgeAtom = Atom.make((get): NavBadge | null => {
  const result = get(pagesAtom)
  if (AsyncResult.isFailure(result)) {
    return { count: 0, tone: "neutral", unreadable: PagesMessages.text("list.error") }
  }
  const broken = (get(knownAtom) ?? []).filter((one) => one.issues.length > 0).length
  return broken === 0 ? null : { count: broken, tone: "waiting" }
})

const ALL: NavigationEntry = {
  label: PagesMessages.text("nav.all"),
  icon: LayoutList,
  path: PATHS.list,
  badge: listBadgeAtom,
}

/** The rows of « Pages » in the menu: each page of mine that stands there, then all of them. */
export const menuAtom = Atom.make((get): ReadonlyArray<NavigationEntry> => {
  const pages = get(knownAtom)
  const drafts = get(draftsAtom)
  if (pages?.length === 0 && AsyncResult.isSuccess(drafts) && drafts.value.length === 0) {
    return [{ label: PagesMessages.text("nav.create"), icon: Plus, path: PATHS.create }]
  }
  return [
    ...standalone(pages ?? []).map(
      ({ name, document }): NavigationEntry => ({
        label: literal(titleOf(name, document)),
        icon: lookOf(document).icon,
        path: `/v/${name}`,
      }),
    ),
    ALL,
  ]
})

/** The pages that open on a target, for its menu. */
export const targetPagesAtom = Atom.make(
  (get): ReadonlyArray<TargetPage> =>
    (get(knownAtom) ?? []).flatMap(({ name, document }) =>
      document?.target === undefined
        ? []
        : [
            {
              key: name,
              kind: document.target,
              label: literal(titleOf(name, document)),
              ...lookOf(document),
              ...(document.description.trim() === ""
                ? {}
                : { description: literal(document.description) }),
              route: (target) => pageRoute(name, target),
            },
          ],
    ),
)

/** The pages that stand in the menu whose words hold `query`, for the command palette. */
export const paletteAtom = Atom.family((query: string) =>
  Atom.make((get): AsyncResult.AsyncResult<ReadonlyArray<PaletteItem>, unknown> => {
    const words = query.trim().toLowerCase()
    return AsyncResult.success(
      standalone(get(knownAtom) ?? []).flatMap(({ name, document }) => {
        const title = titleOf(name, document)
        return `${title} ${document?.description ?? ""}`.toLowerCase().includes(words)
          ? [{ key: name, title, icon: lookOf(document).icon, href: hrefOf(pageRoute(name)) }]
          : []
      }),
    )
  }),
)
