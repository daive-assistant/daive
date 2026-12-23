import type { TargetSummary } from "@daive/sdk/contracts"
import { defineWebPlugin, navigate, type PaletteItem, type TargetCommand } from "@daive/sdk/web"
import { AsyncResult, Atom, type AtomRegistry } from "effect/reactivity"
import { ExternalLink, FilePlus, FileText, NotebookText, Plus, RefreshCw } from "lucide-react"
import { NotionMessages } from "../messages.ts"
import {
  type FollowState,
  NotionPlugin,
  type OpenedPage,
  PAGE_KIND,
  PAGE_PATH,
  PLUGIN_ID,
  pageRoute,
  parseAddress,
  parsePage,
} from "../shared/index.ts"
import { STAGE_LOOKS } from "./components/looks.tsx"
import { NoteOverlay, noteDialogAtom } from "./components/NoteDialog.tsx"
import { PageBeside } from "./components/PageAside.tsx"
import {
  chosenAtom,
  driftedBadgeAtom,
  followedSyncAtom,
  notionAtom,
  openedSyncAtom,
  pagesAtom,
  pagesKeyOf,
  refreshAtom,
} from "./data/notion.ts"
import { isDatabase } from "./model/list.ts"
import { followRoute, once, paletteFilterOf, startsOne } from "./model/page.ts"
import { NotionPage } from "./pages/NotionPage.tsx"

/** The list and the page of a page: one frame, so that the list stays as it was. */
const FRAME = "pages"

/** Picked in the palette, a page is opened: my gesture, which shows it to Claude. */
const opens = (registry: AtomRegistry.AtomRegistry, id: string) => ({
  href: pageRoute(id),
  run: () => {
    registry.set(chosenAtom, id)
    navigate(pageRoute(id))
  },
})

const pageItem = (
  registry: AtomRegistry.AtomRegistry,
  page: {
    readonly id: string
    readonly title: string | null
    readonly key: string | null
  },
): PaletteItem => ({
  key: page.id,
  title:
    page.title === null || page.title.trim() === ""
      ? NotionMessages.text("page.untitled")
      : page.title,
  icon: FileText,
  ...(page.key === null ? {} : { meta: page.key }),
  keywords: [page.key ?? "", page.title ?? ""],
  ...opens(registry, page.id),
  target: { kind: PAGE_KIND, id: page.id },
})

/** The pages read one by one (followed alone, or opened) whose title or key holds `query`. */
const alone = (
  registry: AtomRegistry.AtomRegistry,
  query: string,
  followed: ReadonlyArray<FollowState>,
  opened: ReadonlyArray<OpenedPage>,
): ReadonlyArray<PaletteItem> => {
  const words = query.trim().toLowerCase()
  return [
    ...followed.flatMap(({ follow }) =>
      follow.what._tag === "Page" ? [{ id: follow.what.page, title: follow.name, key: null }] : [],
    ),
    ...opened,
  ]
    .filter((page) =>
      [page.title, page.key].some((one) => one?.toLowerCase().includes(words) === true),
    )
    .map((page) => pageItem(registry, page))
}

/** An address I paste opens its page; one that shows a view of a database, `Follow` on it. */
const pasted = (registry: AtomRegistry.AtomRegistry, query: string): ReadonlyArray<PaletteItem> => {
  const id = parsePage(query)
  if (id === null) return []
  const open: PaletteItem = {
    key: `open:${id}`,
    title: NotionMessages.text("palette.open"),
    icon: FileText,
    ...opens(registry, id),
  }
  const address = parseAddress(query)
  if (address === null) return [open]
  const follow: PaletteItem = {
    key: `follow:${id}`,
    title: NotionMessages.text("palette.follow"),
    icon: Plus,
    href: followRoute(query.trim()),
  }
  return address.view === null ? [open, follow] : [follow]
}

/**
 * One palette atom per query: what a pasted address opens, `New note` and `Follow`, then the pages
 * Daive holds whose title or key match. Nothing is asked of Notion.
 */
const searchPages = Atom.family((query: string) =>
  Atom.make((get): AsyncResult.AsyncResult<ReadonlyArray<PaletteItem>, unknown> => {
    const notion = get(notionAtom)
    if (!AsyncResult.isSuccess(notion)) return AsyncResult.map(notion, () => [])
    if (notion.value._tag === "NotConfigured") return AsyncResult.success([])
    const { followed, opened } = notion.value
    const { registry } = get
    const named = pasted(registry, query)
    if (named.length > 0) return AsyncResult.success(named)
    const commands: ReadonlyArray<PaletteItem> = [
      ...(startsOne(query, ["new note", "note"])
        ? [
            {
              key: "new-note",
              title: NotionMessages.text("palette.newNote"),
              icon: FilePlus,
              run: () => registry.set(noteDialogAtom, { draft: null }),
            },
          ]
        : []),
      ...(startsOne(query, ["follow in notion"])
        ? [
            {
              key: "follow",
              title: NotionMessages.text("palette.follow"),
              icon: Plus,
              href: followRoute(""),
            },
          ]
        : []),
    ]
    const filter = paletteFilterOf(query)
    const lists = followed
      .filter(isDatabase)
      .map((one) => get(pagesAtom(pagesKeyOf(one.follow.id, filter))))
    const rows = lists.flatMap((list) =>
      AsyncResult.isSuccess(list)
        ? list.value.items.map(({ page }) => pageItem(registry, page))
        : [],
    )
    // A database that cannot be searched hides none of the others.
    return AsyncResult.success(
      once([...commands, ...alone(registry, query, followed, opened), ...rows]),
      {
        waiting: lists.some(AsyncResult.isInitial),
      },
    )
  }),
)

/** A page's own lines in the palette, beside its actions: its page in Notion, and a read now. */
const paletteCommands = (target: TargetSummary): ReadonlyArray<TargetCommand> => [
  ...(target.url === null
    ? []
    : [
        {
          key: "notion",
          title: NotionMessages.text("palette.openInNotion"),
          icon: ExternalLink,
          url: target.url,
        },
      ]),
  {
    key: "refresh",
    title: NotionMessages.text("palette.refresh"),
    icon: RefreshCw,
    run: (registry) => {
      // A page is read by itself when I opened it, with its database when it is a row.
      const own = registry.get(openedSyncAtom).filter((one) => one.key === target.ref.id)
      for (const status of own.length > 0 ? own : registry.get(followedSyncAtom)) {
        registry.set(refreshAtom, { payload: { id: status.id } })
      }
    },
  },
]

const PAGE = { component: NotionPage, title: NotionMessages.text("list.title"), frame: FRAME }

export default defineWebPlugin(NotionPlugin, {
  pages: [
    { path: "/", ...PAGE },
    { path: PAGE_PATH, ...PAGE },
  ],
  navigation: [
    {
      label: NotionMessages.text("nav.notion"),
      icon: NotebookText,
      category: "work",
      order: 16,
      path: "/",
      badge: driftedBadgeAtom,
    },
  ],
  targetLooks: {
    [PAGE_KIND]: {
      icon: FileText,
      listPath: () => "/",
      stages: STAGE_LOOKS,
      paletteCommands,
      detail: PageBeside,
    },
  },
  overlays: [NoteOverlay],
  palette: [
    {
      id: `${PLUGIN_ID}.page`,
      group: NotionMessages.text("palette.group"),
      icon: FileText,
      minQuery: 1,
      search: searchPages,
    },
  ],
})
