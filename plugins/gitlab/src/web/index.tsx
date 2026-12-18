import { pageField, type TargetSummary } from "@daive/sdk/contracts"
import {
  defineWebPlugin,
  navigate,
  type PaletteItem,
  type TargetCommand,
  usePageContext,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { ExternalLink, GitPullRequest, RefreshCw } from "lucide-react"
import { useEffect } from "react"
import { GitLabMessages } from "../messages.ts"
import { MERGE_REQUEST_KIND, PLUGIN_ID } from "../shared/model.ts"
import { GitLabPlugin } from "../shared/plugin.ts"
import {
  mergeRequestRoute,
  mergeRequestRouteOf,
  parseReference,
  referenceOf,
} from "../shared/reference.ts"
import { STAGE_LOOKS } from "./components/looks.tsx"
import { attentionBadgeAtom, matchesAtom, refreshAtom, syncAtom } from "./data/gitlab.ts"
import { listPathOf, targetRefOf, withoutDraftPrefix } from "./model/list.ts"
import MergeRequestPage, { MergeRequestBeside } from "./pages/MergeRequestPage.tsx"
import { LIST_ROUTE, MergeRequestsPage } from "./pages/MergeRequestsPage.tsx"

/** `#/p/gitlab`: the list is the plugin's page. */
const Home = () => {
  usePageContext({ owner: PLUGIN_ID, kind: "page", fields: { page: pageField.technical("home") } })
  useEffect(() => navigate(LIST_ROUTE, { replace: true }), [])
  return null
}

/**
 * One palette atom per query: the merge requests Daive holds whose reference, title, branch or
 * author match; and a reference typed whole, opened by its page even when no list holds it.
 */
const searchMergeRequests = Atom.family((query: string) =>
  Atom.map(matchesAtom(query), (result) =>
    AsyncResult.map(result, (items) => {
      const found = items.map((item): PaletteItem => {
        const mr = item.mergeRequest
        const reference = referenceOf(mr)
        return {
          key: mr.id,
          title: withoutDraftPrefix(mr.title),
          meta: reference,
          icon: GitPullRequest,
          keywords: [reference, mr.title, mr.sourceBranch],
          href: mergeRequestRouteOf(reference),
          target: targetRefOf(mr),
        }
      })
      const typed = parseReference(query.trim())
      if (typed === null) return found
      const reference = referenceOf(typed)
      if (items.some((item) => referenceOf(item.mergeRequest) === reference)) return found
      return [
        ...found,
        {
          key: `open:${reference}`,
          title: GitLabMessages.text("palette.open", { reference }),
          icon: GitPullRequest,
          href: mergeRequestRoute(typed),
        },
      ]
    }),
  ),
)

/**
 * A merge request's own lines in the palette, beside its actions: its page on GitLab, and reading
 * the merge requests again from GitLab now.
 */
const paletteCommands = (target: TargetSummary): ReadonlyArray<TargetCommand> => [
  ...(target.url === null
    ? []
    : [
        {
          key: "gitlab",
          title: GitLabMessages.text("palette.openOnGitLab"),
          icon: ExternalLink,
          url: target.url,
        },
      ]),
  {
    key: "refresh",
    title: GitLabMessages.text("palette.refresh"),
    icon: RefreshCw,
    run: (registry) => {
      for (const status of registry.get(syncAtom)) {
        registry.set(refreshAtom, { payload: { id: status.id } })
      }
    },
  },
]

export default defineWebPlugin(GitLabPlugin, {
  pages: [
    { path: "/", component: Home, title: GitLabMessages.text("nav.mergeRequests") },
    {
      path: "/merge-requests",
      component: MergeRequestsPage,
      title: GitLabMessages.text("list.title"),
    },
    {
      // A reference holds its group's slashes (`team/api!42`), and the page its tab after them.
      path: "/mr/*",
      component: MergeRequestPage,
      title: GitLabMessages.text("nav.mergeRequest"),
    },
  ],
  navigation: [
    {
      label: GitLabMessages.text("nav.mergeRequests"),
      icon: GitPullRequest,
      order: 20,
      path: "/merge-requests",
      match: "/",
      badge: attentionBadgeAtom,
    },
  ],
  targetLooks: {
    [MERGE_REQUEST_KIND]: {
      icon: GitPullRequest,
      listPath: listPathOf,
      stages: STAGE_LOOKS,
      paletteCommands,
      detail: MergeRequestBeside,
    },
  },
  palette: [
    {
      id: `${PLUGIN_ID}.merge_request`,
      group: GitLabMessages.text("palette.group"),
      icon: GitPullRequest,
      minQuery: 1,
      search: searchMergeRequests,
    },
  ],
})
