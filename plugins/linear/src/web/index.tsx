import type { TargetSummary } from "@daive/sdk/contracts"
import { defineWebPlugin, type PaletteItem, type TargetCommand } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { ExternalLink, ListTodo, Plus, RefreshCw } from "lucide-react"
import { LinearMessages } from "../messages.ts"
import {
  ISSUE_KIND,
  ISSUE_PATH,
  issueRoute,
  LinearPlugin,
  PLUGIN_ID,
  parseIssueUrl,
  parseKey,
} from "../shared/index.ts"
import { STAGE_LOOKS } from "./components/looks.tsx"
import { StartWatch } from "./components/StartToast.tsx"
import { issuesAtom, issuesKeyOf, needsMeBadgeAtom, refreshAtom, syncAtom } from "./data/linear.ts"
import { IssueBeside } from "./pages/IssuePage.tsx"
import { IssuesPage } from "./pages/IssuesPage.tsx"

/** The list and the page of an issue: one frame, so that the list stays as it was. */
const FRAME = "issues"

/** The list with the dialog of a new issue open (`Shift+C` there). */
const NEW_ISSUE_ROUTE = `/p/${PLUGIN_ID}?new=issue`

/** The words typed in the palette, as a filter of titles and keys: never a filter's syntax. */
const paletteFilterOf = (query: string): string => {
  const words = query.replace(/["\\]/g, " ").trim()
  return words === "" ? "" : `title:"${words}" OR key:"${words}"`
}

/**
 * One palette atom per query: the issues the copy holds whose key or title match; and a key typed
 * whole (or a link of Linear), opened by its page even when the copy does not hold it.
 */
const searchIssues = Atom.family((query: string) =>
  Atom.map(issuesAtom(issuesKeyOf("all", paletteFilterOf(query))), (result) =>
    AsyncResult.map(result, (page) => {
      const found = page.items.slice(0, 20).map(
        ({ issue }): PaletteItem => ({
          key: issue.id,
          title: issue.title,
          meta: issue.key,
          icon: ListTodo,
          keywords: [issue.key, issue.title],
          href: issueRoute(issue.key),
          target: { kind: ISSUE_KIND, id: issue.id },
        }),
      )
      const words = query.trim().toLowerCase()
      const creates =
        words.length >= 2 && ["new issue", "create issue"].some((one) => one.startsWith(words))
          ? [
              {
                key: "new-issue",
                title: LinearMessages.text("palette.newIssue"),
                icon: Plus,
                href: NEW_ISSUE_ROUTE,
              } satisfies PaletteItem,
            ]
          : []
      const typed = parseKey(query) ?? parseIssueUrl(query)
      if (typed === null || page.items.some(({ issue }) => issue.key === typed.key))
        return [...creates, ...found]
      return [
        ...creates,
        {
          key: `open:${typed.key}`,
          title: LinearMessages.text("palette.open", { key: typed.key }),
          icon: ListTodo,
          href: issueRoute(typed.key),
        },
        ...found,
      ]
    }),
  ),
)

/** An issue's own lines in the palette, beside its actions: its page in Linear, and a read now. */
const paletteCommands = (target: TargetSummary): ReadonlyArray<TargetCommand> => [
  ...(target.url === null
    ? []
    : [
        {
          key: "linear",
          title: LinearMessages.text("palette.openInLinear"),
          icon: ExternalLink,
          url: target.url,
        },
      ]),
  {
    key: "refresh",
    title: LinearMessages.text("palette.refresh"),
    icon: RefreshCw,
    run: (registry) => {
      for (const status of registry.get(syncAtom)) {
        registry.set(refreshAtom, { payload: { id: status.id } })
      }
    },
  },
]

export default defineWebPlugin(LinearPlugin, {
  pages: [
    {
      path: "/",
      component: IssuesPage,
      title: LinearMessages.text("list.title"),
      frame: FRAME,
    },
    {
      path: ISSUE_PATH,
      component: IssuesPage,
      title: LinearMessages.text("list.title"),
      frame: FRAME,
    },
  ],
  navigation: [
    {
      label: LinearMessages.text("nav.issues"),
      icon: ListTodo,
      category: "work",
      order: 15,
      path: "/",
      badge: needsMeBadgeAtom,
    },
  ],
  targetLooks: {
    [ISSUE_KIND]: {
      icon: ListTodo,
      listPath: () => "/",
      stages: STAGE_LOOKS,
      paletteCommands,
      detail: IssueBeside,
    },
  },
  background: StartWatch,
  palette: [
    {
      id: `${PLUGIN_ID}.issue`,
      group: LinearMessages.text("palette.group"),
      icon: ListTodo,
      minQuery: 1,
      search: searchIssues,
    },
  ],
})
