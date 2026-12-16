import { pageField } from "@daive/sdk/contracts"
import { defineWebPlugin, navigate, type PaletteItem, usePageContext } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { GitPullRequest } from "lucide-react"
import { useEffect } from "react"
import { GitLabMessages } from "../messages.ts"
import { PLUGIN_ID } from "../shared/model.ts"
import {
  mergeRequestRoute,
  mergeRequestRouteOf,
  parseReference,
  referenceOf,
} from "../shared/reference.ts"
import { attentionBadgeAtom, matchesAtom } from "./data/gitlab.ts"
import { withoutDraftPrefix } from "./model/list.ts"
import MergeRequestPage from "./pages/MergeRequestPage.tsx"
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

export default defineWebPlugin({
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
