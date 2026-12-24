import { useT } from "@daive/sdk/i18n/react"
import { Button, CodeBlock } from "@daive/sdk/ui"
import { hrefOf, VaultButton } from "@daive/sdk/web"
import { Database, KeyRound, type LucideIcon, Settings2 } from "lucide-react"
import type { ReactNode } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import { PLUGIN_ID } from "../../shared/index.ts"
import { SETTINGS_ROUTE } from "../model/addresses.ts"

/** A Neo4j of mine on this machine, that nothing else reaches; its data outlives it. */
const DOCKER = `docker run -d --name daive-neo4j --restart unless-stopped \\
  -p 127.0.0.1:7474:7474 -p 127.0.0.1:7687:7687 \\
  -v daive-neo4j:/data \\
  -e NEO4J_AUTH=neo4j/a-password-of-mine \\
  neo4j:community`

const Step = ({
  icon: Icon,
  title,
  help,
  children,
}: {
  readonly icon: LucideIcon
  readonly title: string
  readonly help: string
  readonly children: ReactNode
}) => (
  <li className="flex min-w-0 gap-3 rounded-xl border border-default bg-raised p-4">
    <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-tertiary" />
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-body font-medium text-primary">{title}</h2>
        <p className="text-small text-secondary">{help}</p>
      </div>
      {children}
    </div>
  </li>
)

/** Before anything: my own Neo4j, its address, its password. The page follows by itself. */
export const ConnectStep = ({ origin }: { readonly origin: string }) => {
  const t = useT(KnowledgeMessages)
  return (
    <div className="flex max-w-[720px] min-w-0 flex-col gap-4">
      <p className="text-body text-secondary">{t("connect.intro")}</p>
      <ol className="flex min-w-0 flex-col gap-3">
        <Step icon={Database} title={t("connect.base")} help={t("connect.baseHelp")}>
          <CodeBlock language="bash" code={DOCKER} wrap />
        </Step>
        <Step
          icon={Settings2}
          title={t("connect.address")}
          help={t("connect.addressHelp", { address: origin })}
        >
          <div>
            <Button size="sm" href={hrefOf(SETTINGS_ROUTE)}>
              {t("settings.open")}
            </Button>
          </div>
        </Step>
        <Step icon={KeyRound} title={t("connect.password")} help={t("connect.passwordHelp")}>
          <div>
            <VaultButton
              size="sm"
              variant="primary"
              about={{ owner: PLUGIN_ID, name: "password", to: origin }}
            >
              {t("connect.passwordAdd")}
            </VaultButton>
          </div>
        </Step>
      </ol>
      <p role="status" className="text-small text-tertiary">
        {t("connect.waiting")}
      </p>
    </div>
  )
}
