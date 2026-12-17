import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState, ErrorState, Page, PageHeader, SkeletonText } from "@daive/sdk/ui"
import { causeTextOf, daiveToolName, defineWebPlugin, hrefOf, usePageContext } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Bot, Plus } from "lucide-react"
import { AgentMessages } from "../messages.ts"
import { ProposalCard } from "./components/ProposalCard.tsx"
import { agentsAtom, PLUGIN_ID } from "./data/atoms.ts"
import { AgentDraftPage, AgentEditPage, AgentNewPage } from "./pages/AgentEditorPage.tsx"
import { editorRoute, newRoute } from "./routes.ts"

/**
 * `/p/agents`: my agents by name, each leading to its editor, and "New agent". A stand-in until
 * the list page (its runs, its filters, its templates) takes this route.
 */
const AgentsHome = () => {
  usePageContext({ owner: PLUGIN_ID, kind: "page", fields: { page: pageField.technical("list") } })
  const t = useT(AgentMessages)
  const agents = useAtomValue(agentsAtom)
  const header = (
    <PageHeader
      title={t("page.title")}
      documentTitle={t("page.title")}
      description={t("page.description")}
      actions={
        <Button variant="primary" icon={Plus} href={hrefOf(newRoute())}>
          {t("page.new")}
        </Button>
      }
    />
  )
  if (AsyncResult.isInitial(agents)) {
    return (
      <Page header={header}>
        <div role="status" aria-label={t("editor.loading")}>
          <SkeletonText lines={4} />
        </div>
      </Page>
    )
  }
  if (!AsyncResult.isSuccess(agents)) {
    return (
      <Page header={header}>
        <ErrorState
          title={t("list.errorTitle")}
          message={
            AsyncResult.isFailure(agents) ? <TextView text={causeTextOf(agents.cause)} /> : null
          }
        />
      </Page>
    )
  }
  if (agents.value.length === 0) {
    return (
      <Page header={header}>
        <EmptyState
          icon={Bot}
          title={t("page.new")}
          description={t("empty.description")}
          primary={
            <Button variant="primary" icon={Plus} href={hrefOf(newRoute())}>
              {t("page.new")}
            </Button>
          }
        />
      </Page>
    )
  }
  return (
    <Page header={header}>
      <ul className="flex flex-col divide-y divide-subtle rounded-xl border border-default bg-raised">
        {agents.value.map((entry) => (
          <li key={entry.name}>
            <a
              href={hrefOf(editorRoute(entry.name))}
              className="flex min-h-row flex-col justify-center px-3 py-2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              <span className="font-medium text-primary">
                {entry.document?.label.trim() || entry.name}
              </span>
              <span className="truncate text-small text-secondary">
                {entry.document === null
                  ? t("list.unreadable")
                  : entry.issues.length > 0
                    ? t("list.issues", { count: entry.issues.length })
                    : entry.document.description}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Page>
  )
}

export default defineWebPlugin({
  toolCards: {
    [daiveToolName(PLUGIN_ID, "propose_agent")]: {
      card: ProposalCard,
      open: true,
      label: AgentMessages.text("tool.proposeAgent"),
    },
    [daiveToolName(PLUGIN_ID, "list_agents")]: { label: AgentMessages.text("tool.listAgents") },
    [daiveToolName(PLUGIN_ID, "read_agent")]: { label: AgentMessages.text("tool.readAgent") },
    [daiveToolName(PLUGIN_ID, "check_agent")]: { label: AgentMessages.text("tool.checkAgent") },
  },
  pages: [
    { path: "/", component: AgentsHome, title: AgentMessages.text("page.title") },
    { path: "/new", component: AgentNewPage, title: AgentMessages.text("editor.newTitle") },
    { path: "/d/:id", component: AgentDraftPage, title: AgentMessages.text("editor.newTitle") },
    { path: "/a/:name", component: AgentEditPage, title: AgentMessages.text("page.title") },
  ],
  navigation: [{ label: AgentMessages.text("nav"), icon: Bot, order: 30 }],
})
