import { pageField, type TargetSummary } from "@daive/sdk/contracts"
import {
  defineWebPlugin,
  navigate,
  type PaletteItem,
  type TargetCommand,
  usePageContext,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { CircleDot, ExternalLink, GitPullRequest, RefreshCw } from "lucide-react"
import { useEffect } from "react"
import { GitHubMessages } from "../messages.ts"
import { ISSUE_KIND, PLUGIN_ID, PULL_REQUEST_KIND } from "../shared/model.ts"
import { GitHubPlugin } from "../shared/plugin.ts"
import { parseAnyReference, pullRequestRoute, referenceOf, routeOf } from "../shared/reference.ts"
import { ISSUE_STAGE_LOOKS, STAGE_LOOKS } from "./components/looks.tsx"
import { LIST_ROUTES } from "./components/Read.tsx"
import {
  attentionBadgeAtom,
  issuesSyncAtom,
  matchesAtom,
  refreshAtom,
  syncAtom,
  viewsAtom,
} from "./data/github.ts"
import { listPathOf, targetRefOf } from "./model/list.ts"
import { IssueBeside, IssuePage } from "./pages/IssuePage.tsx"
import { IssuesPage } from "./pages/IssuesPage.tsx"
import { OpenPage } from "./pages/OpenPage.tsx"
import PullRequestPage, { PullRequestBeside } from "./pages/PullRequestPage.tsx"
import { PullRequestsPage } from "./pages/PullRequestsPage.tsx"

/** `#/p/github`: the list is the plugin's page. */
const Home = () => {
  usePageContext({ owner: PLUGIN_ID, kind: "page", fields: { page: pageField.technical("home") } })
  useEffect(() => navigate(LIST_ROUTES.pullRequest, { replace: true }), [])
  return null
}

/**
 * One palette atom per query: the pull requests Daive holds whose reference, title, branch or
 * author match; and a reference or an address of GitHub typed whole, opened by its page even when no list holds it.
 */
const searchPullRequests = Atom.family((query: string) =>
  Atom.make((get) =>
    AsyncResult.map(get(matchesAtom(query)), (items) => {
      const found = items.map((item): PaletteItem => {
        const pr = item.pullRequest
        const reference = referenceOf(pr)
        return {
          key: pr.id,
          title: pr.title,
          meta: reference,
          icon: GitPullRequest,
          keywords: [reference, pr.title, pr.sourceBranch],
          href: pullRequestRoute(pr),
          target: targetRefOf(pr),
        }
      })
      const views = AsyncResult.getOrElse(get(viewsAtom), () => null)
      // Only an address of my server is one of GitHub's.
      const typed = views?._tag === "Ready" ? parseAnyReference(query.trim(), views.origin) : null
      if (typed === null) return found
      const reference = referenceOf(typed)
      if (items.some((item) => referenceOf(item.pullRequest) === reference)) return found
      return [
        ...found,
        {
          key: `open:${reference}`,
          title: GitHubMessages.text("palette.open", { reference }),
          icon: typed.kind === "issue" ? CircleDot : GitPullRequest,
          href: routeOf(typed),
        },
      ]
    }),
  ),
)

/**
 * The lines of a pull request or an issue in the palette, beside its actions: its page on GitHub,
 * and reading its list again from GitHub now.
 */
const paletteCommands =
  (sync: typeof syncAtom) =>
  (target: TargetSummary): ReadonlyArray<TargetCommand> => [
    ...(target.url === null
      ? []
      : [
          {
            key: "github",
            title: GitHubMessages.text("palette.openOnGitHub"),
            icon: ExternalLink,
            url: target.url,
          },
        ]),
    {
      key: "refresh",
      title: GitHubMessages.text("palette.refresh"),
      icon: RefreshCw,
      run: (registry) => {
        for (const status of registry.get(sync)) {
          registry.set(refreshAtom, { payload: { id: status.id } })
        }
      },
    },
  ]

export default defineWebPlugin(GitHubPlugin, {
  pages: [
    { path: "/", component: Home, title: GitHubMessages.text("nav.pullRequests") },
    {
      path: "/pull-requests",
      component: PullRequestsPage,
      title: GitHubMessages.text("nav.pullRequests"),
    },
    {
      // A repository's name holds a slash (`acme/api/42`), and the page its tab after them.
      path: "/pr/*",
      component: PullRequestPage,
      title: GitHubMessages.text("kind.pullRequest"),
    },
    { path: "/issues", component: IssuesPage, title: GitHubMessages.text("nav.issues") },
    { path: "/issue/*", component: IssuePage, title: GitHubMessages.text("kind.issue") },
    { path: "/open/*", component: OpenPage, title: GitHubMessages.text("nav.pullRequests") },
  ],
  navigation: [
    {
      label: GitHubMessages.text("nav.pullRequests"),
      icon: GitPullRequest,
      order: 21,
      path: "/pull-requests",
      badge: attentionBadgeAtom,
    },
    {
      label: GitHubMessages.text("nav.issues"),
      icon: CircleDot,
      order: 21.5,
      path: "/issues",
    },
  ],
  targetLooks: {
    [PULL_REQUEST_KIND]: {
      icon: GitPullRequest,
      listPath: listPathOf,
      stages: STAGE_LOOKS,
      paletteCommands: paletteCommands(syncAtom),
      detail: PullRequestBeside,
    },
    [ISSUE_KIND]: {
      icon: CircleDot,
      stages: ISSUE_STAGE_LOOKS,
      paletteCommands: paletteCommands(issuesSyncAtom),
      detail: IssueBeside,
    },
  },
  palette: [
    {
      id: `${PLUGIN_ID}.pull_request`,
      group: GitHubMessages.text("nav.pullRequests"),
      icon: GitPullRequest,
      minQuery: 1,
      search: searchPullRequests,
    },
  ],
})
