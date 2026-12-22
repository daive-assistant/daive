import { issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Dialog, IconButton, KeyValueGrid, Skeleton, Tooltip } from "@daive/sdk/ui"
import { causeTextOf, navigate, pluginRoute } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Bot, Info, TriangleAlert } from "lucide-react"
import { type ReactNode, useState } from "react"
import { SkillsMessages } from "../../messages.ts"
import { ARGUMENTS_INPUT, canBeAgent } from "../../shared/agent.ts"
import type { SkillSummary } from "../../shared/skill.ts"
import { createAgentAtom, detailKey, skillAgentAtom } from "../data/atoms.ts"

/** The plugin that keeps the agents, which this one depends on. */
const AGENTS = "agents"

/** One line of the agent to be created. */
const Line = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="contents">
    <dt className="text-small text-secondary">{label}</dt>
    <dd className="min-w-0 text-body break-words text-primary">{children}</dd>
  </div>
)

/**
 * "Run this skill as an agent": the agent to be created, field by field as the server would save
 * it, what the skill runs without asking, then "Create the agent", which opens it in Agents.
 */
export const AgentDialog = ({
  skill,
  onClose,
}: {
  readonly skill: SkillSummary
  readonly onClose: () => void
}) => {
  const t = useT(SkillsMessages)
  const atom = skillAgentAtom(detailKey(skill.place, skill.folder))
  const preview = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const create = useAtomSet(createAgentAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)

  const seen = AsyncResult.isSuccess(preview) ? preview.value : null

  const submit = async () => {
    if (seen === null || pending) return
    setPending(true)
    setFailure(null)
    const exit = await create({
      payload: { place: skill.place, folder: skill.folder, base: seen.digest },
    })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      onClose()
      navigate(pluginRoute(AGENTS, `/a/${encodeURIComponent(exit.value.name)}`))
      return
    }
    setFailure(<TextView text={causeTextOf(exit.cause)} />)
    // Maybe because the skill changed: the agent shown is the one a second try would save.
    refresh()
  }

  const agent = seen?.agent ?? null
  const unasked = seen?.unasked ?? []
  const issues = seen?.issues ?? []

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      size="md"
      tile={<Bot aria-hidden className="size-5 text-accent" />}
      title={t("agent.title")}
      footerStatus={
        failure === null ? null : (
          <span className="text-small text-danger" role="alert">
            {failure}
          </span>
        )
      }
      footer={
        <Button
          variant="primary"
          icon={Bot}
          pending={pending}
          disabled={agent === null || issues.length > 0}
          onClick={() => void submit()}
        >
          {t("agent.create")}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-body text-secondary">{t("agent.intro", { command: skill.command })}</p>
        {AsyncResult.isFailure(preview) && agent === null ? (
          <Banner tone="danger" icon={TriangleAlert}>
            <span className="font-medium">{t("agent.loadFailed")}</span>
            <span className="block break-words">
              <TextView text={causeTextOf(preview.cause)} />
            </span>
          </Banner>
        ) : agent === null ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <>
            {issues.length === 0 ? null : (
              <Banner tone="danger" icon={TriangleAlert}>
                <span className="font-medium">{t("agent.issues")}</span>
                {issues.map((issue, index) => (
                  <span key={index} className="block">
                    <TextView text={issueText(issue)} />
                  </span>
                ))}
              </Banner>
            )}
            <section aria-labelledby="agent-fields" className="flex flex-col gap-2.5">
              <h3 id="agent-fields" className="text-small font-semibold text-primary">
                {t("agent.section")}
              </h3>
              <dl
                data-testid="agent-fields"
                className="grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2"
              >
                <Line label={t("agent.field.name")}>
                  <span className="font-mono text-small">{agent.name}</span>
                </Line>
                <Line label={t("agent.field.label")}>{agent.label}</Line>
                <Line label={t("agent.field.description")}>{agent.description || "—"}</Line>
                <Line label={t("agent.field.instructions")}>
                  <span className="font-mono text-small">{agent.instructions}</span>
                </Line>
                <Line label={t("agent.field.inputs")}>
                  {agent.inputs.length === 0 ? (
                    t("agent.none")
                  ) : (
                    <KeyValueGrid
                      items={agent.inputs.map((input) => ({
                        key: input.name,
                        value: "literal" in input.label ? input.label.literal : input.name,
                        source:
                          input.name === ARGUMENTS_INPUT || input.required === false
                            ? t("agent.optional")
                            : t("agent.required"),
                      }))}
                    />
                  )}
                </Line>
                <Line label={t("agent.field.model")}>{agent.model ?? t("agent.default")}</Line>
                <Line label={t("agent.field.effort")}>{agent.effort ?? t("agent.default")}</Line>
                <Line label={t("agent.field.autonomy")}>{t("agent.ask")}</Line>
                <Line label={t("agent.field.effects")}>
                  {agent.effects === "external"
                    ? t("agent.effects.external")
                    : t("agent.effects.local")}
                </Line>
              </dl>
            </section>
            <section aria-labelledby="agent-unasked" className="flex flex-col gap-2">
              <h3 id="agent-unasked" className="text-small font-semibold text-primary">
                {t("agent.unasked")}
              </h3>
              {unasked.length === 0 ? (
                <p className="text-body text-secondary">{t("agent.unaskedNone")}</p>
              ) : (
                <>
                  <ul data-testid="agent-unasked" className="flex flex-col gap-1">
                    {unasked.map((line) => (
                      <li
                        key={line}
                        className="rounded-md bg-sunken px-2 py-1 font-mono text-small break-all text-primary"
                      >
                        {line}
                      </li>
                    ))}
                  </ul>
                  <p className="text-small text-secondary">{t("agent.unaskedHelp")}</p>
                </>
              )}
            </section>
            {skill.place._tag === "Workspace" ? (
              <Banner tone="waiting" icon={Info}>
                {t("agent.workspaceOnly", { workspace: skill.placeName ?? skill.place.workspace })}
              </Banner>
            ) : null}
            <ul className="flex list-disc flex-col gap-1 pl-5 text-small text-secondary">
              {agent.inputs.length === 0 ? null : <li>{t("agent.fenced")}</li>}
              <li>{t("agent.copy")}</li>
            </ul>
          </>
        )}
      </div>
    </Dialog>
  )
}

/**
 * "Make it an agent" on a skill: an icon on its row, a button in its editor's header; nothing
 * for a skill that cannot run with `/`.
 */
export const MakeAgentButton = ({
  skill,
  labelled = false,
  size,
}: {
  readonly skill: SkillSummary
  /** With its words, in a page's header; an icon alone on a row. */
  readonly labelled?: boolean
  readonly size?: "sm" | undefined
}) => {
  const t = useT(SkillsMessages)
  const [open, setOpen] = useState(false)
  if (!canBeAgent(skill)) return null
  return (
    <>
      {labelled ? (
        <Button variant="secondary" size={size} icon={Bot} onClick={() => setOpen(true)}>
          {t("agent.make")}
        </Button>
      ) : (
        <Tooltip content={t("agent.make")}>
          <IconButton
            size="sm"
            icon={Bot}
            label={`${t("agent.make")} /${skill.command}`}
            onClick={() => setOpen(true)}
          />
        </Tooltip>
      )}
      {open ? <AgentDialog skill={skill} onClose={() => setOpen(false)} /> : null}
    </>
  )
}
