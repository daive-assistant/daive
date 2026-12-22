import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, ConfirmDialog } from "@daive/sdk/ui"
import { causeTextOf, hrefOf, pluginRoute, useHost } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { Eye, Pencil, Trash2 } from "lucide-react"
import { useState } from "react"
import { SkillsMessages } from "../../messages.ts"
import { canBeAgent } from "../../shared/agent.ts"
import type { SkillSummary } from "../../shared/skill.ts"
import { deleteSkillAtom, PLUGIN_ID } from "../data/atoms.ts"
import { editorPath } from "../model/list.ts"
import { MakeAgentButton } from "./AgentDialog.tsx"

/** "Delete" on a skill I may write: it asks first, and says what goes. */
const DeleteButton = ({
  skill,
  digest,
}: {
  readonly skill: SkillSummary
  /** The fingerprint of the skill shown: one changed since is not deleted. */
  readonly digest: string
}) => {
  const t = useT(SkillsMessages)
  const host = useHost()
  const remove = useAtomSet(deleteSkillAtom, { mode: "promiseExit" })
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button variant="danger" size="sm" icon={Trash2} onClick={() => setAsking(true)}>
        {t("delete.action")}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="danger"
        title={t("delete.title", { command: skill.command })}
        body={
          <span className="flex flex-col gap-1">
            <span>
              {skill.linkTarget === null
                ? t("delete.folder", { count: skill.fileCount })
                : t("delete.link")}
            </span>
            {canBeAgent(skill) ? <span>{t("delete.agents")}</span> : null}
            <code className="font-mono text-[12px] break-all text-secondary">{skill.path}</code>
          </span>
        }
        confirmLabel={t("delete.action")}
        onConfirm={async () => {
          const exit = await remove({
            payload: { place: skill.place, folder: skill.folder, base: digest },
          })
          if (Exit.isFailure(exit)) throw exit.cause
          host.toast({
            tone: "success",
            title: SkillsMessages.text("delete.done", { command: skill.command }),
          })
        }}
        describeError={(cause) =>
          Cause.isCause(cause) ? <TextView text={causeTextOf(cause)} /> : null
        }
      />
    </>
  )
}

/** The actions of an unfolded skill: open it, make it an agent, delete it. */
export const SkillActions = ({ skill }: { readonly skill: SkillSummary }) => {
  const t = useT(SkillsMessages)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        size="sm"
        icon={skill.writable ? Pencil : Eye}
        href={hrefOf(pluginRoute(PLUGIN_ID, editorPath(skill)))}
      >
        {skill.writable ? t("list.edit") : t("list.view")}
      </Button>
      <MakeAgentButton skill={skill} labelled size="sm" />
      {skill.writable && skill.digest !== null ? (
        <DeleteButton skill={skill} digest={skill.digest} />
      ) : null}
    </div>
  )
}
