import type { Launchable, Text, Workspace } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  Form,
  Input,
  ListSkeleton,
  Section,
  Select,
  Switch,
} from "@daive/sdk/ui"
import {
  AloneSwitch,
  catalogAtom,
  causeTextOf,
  hrefOf,
  loadableOf,
  pluginRoute,
  usePluginActive,
  workspacesAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { type Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CirclePause, CirclePlay, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import { FEEDING_RULE, type Feeding, PLUGIN_ID } from "../../shared/index.ts"
import { saveFeedingAtom } from "../data/knowledge.ts"
import {
  draftOf,
  type FeedingDraft,
  type FeedingProblem,
  feedingOf,
  filledOf,
  foldersOf,
  keepersOf,
  problemsOf,
} from "../model/feeding.ts"

/** The agents' page that makes one from the template « Keep my knowledge », when Agents is there. */
const TEMPLATE_HREF = hrefOf(pluginRoute("agents", "/new?template=keep-my-knowledge"))

const FeedForm = ({
  feeding,
  launchables,
  workspaces,
  onClose,
}: {
  readonly feeding: Feeding | null
  readonly launchables: ReadonlyArray<Launchable>
  readonly workspaces: ReadonlyArray<Workspace>
  readonly onClose: () => void
}) => {
  const t = useT(KnowledgeMessages)
  const text = useText()
  const hasAgents = usePluginActive("agents")
  const save = useAtomSet(saveFeedingAtom, { mode: "promiseExit" })
  const [edited, setEdited] = useState<FeedingDraft | null>(null)
  const [paused, setPaused] = useState(feeding?.paused ?? false)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [refusal, setRefusal] = useState<Text | null>(null)

  const agents = keepersOf(launchables)
  const draft = filledOf(edited ?? draftOf(feeding), agents, workspaces)
  const agent = agents.find((one) => one.subject.name === draft.agent)
  const folders = foldersOf(agent, workspaces)
  const problems = problemsOf(draft, agents, workspaces)
  // What I did not fill in yet is not said wrong before I try to save.
  const shown = problems.filter((one) => tried || !["agent", "workspace"].includes(one))
  const problemOf = (...of: ReadonlyArray<FeedingProblem>) => {
    const one = shown.find((problem) => of.includes(problem))
    return one === undefined ? undefined : t(`feed.problem.${one}`)
  }
  const edit = (more: Partial<FeedingDraft>) => {
    setRefusal(null)
    setEdited({ ...draft, ...more })
  }
  const submit = async () => {
    const next = feedingOf(draft, paused)
    if (saving) return
    setTried(true)
    if (next === null || problems.length > 0) return
    setSaving(true)
    const exit = await save({ payload: { feeding: next } })
    setSaving(false)
    if (Exit.isFailure(exit)) return setRefusal(causeTextOf(exit.cause))
    // The first time, the dialog stays: whether it starts alone is what comes next.
    if (feeding === null) setEdited(null)
    else onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      size="lg"
      title={t("feed.title")}
      description={t("feed.help")}
      dirty={edited !== null || paused !== (feeding?.paused ?? false)}
      footerStatus={
        refusal === null ? undefined : (
          <span role="alert" className="text-small text-danger">
            <TextView text={refusal} />
          </span>
        )
      }
      footer={
        <>
          {feeding === null ? null : (
            <Button variant="danger" onClick={() => setStopping(true)}>
              {t("feed.stop")}
            </Button>
          )}
          <Button onClick={onClose}>{t("close")}</Button>
          <Button variant="primary" pending={saving} onClick={() => void submit()}>
            {t(feeding === null ? "feed.start" : "save")}
          </Button>
        </>
      }
    >
      <Form aria-label={t("feed.title")} onSubmit={() => void submit()}>
        <Field
          label={t("feed.agent")}
          help={t("feed.agentHelp")}
          error={problemOf("agent", "agentGone")}
          warning={
            agent !== undefined && agent.issues.length > 0 ? t("feed.agentIssues") : undefined
          }
        >
          {(ids) => (
            <div className="flex flex-wrap items-center gap-2">
              {agents.length === 0 ? (
                <p id={ids.id} className="text-body text-secondary">
                  {t("feed.agentNone")}
                </p>
              ) : (
                <Select<string>
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  className="w-72"
                  placeholder={t("feed.agentPick")}
                  value={agent === undefined ? null : draft.agent}
                  onChange={(next) => edit({ agent: next })}
                  options={agents.map((one) => ({
                    value: one.subject.name,
                    label: text(one.label),
                  }))}
                />
              )}
              {hasAgents ? (
                <Button size="sm" href={TEMPLATE_HREF}>
                  {t("feed.agentMake")}
                </Button>
              ) : null}
            </div>
          )}
        </Field>
        <Field
          label={t("feed.folder")}
          help={t("feed.folderHelp")}
          error={problemOf("workspace", "workspaceGone")}
        >
          {(ids) =>
            folders.length === 0 ? (
              <p id={ids.id} className="text-body text-secondary">
                {t(
                  workspaces.some((one) => one.available) ? "feed.folderUnfit" : "feed.folderNone",
                )}
              </p>
            ) : (
              <Select<string>
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                className="w-72"
                placeholder={t("feed.folderPick")}
                value={folders.some((one) => one.id === draft.workspace) ? draft.workspace : null}
                onChange={(workspace) => edit({ workspace })}
                options={folders.map((one) => ({ value: one.id, label: one.name }))}
              />
            )
          }
        </Field>
        <Field label={t("feed.perDay")} help={t("feed.perDayHelp")} error={problemOf("perDay")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              inputMode="numeric"
              className="w-44"
              value={draft.perDay}
              onChange={(event) => edit({ perDay: event.target.value })}
              trailing={<span className="text-small text-tertiary">{t("feed.perDayUnit")}</span>}
            />
          )}
        </Field>
        {feeding === null ? null : (
          <>
            <Switch
              checked={paused}
              onChange={setPaused}
              label={t("feed.pause")}
              description={t("feed.pauseHelp")}
            />
            <AloneSwitch owner={PLUGIN_ID} rule={FEEDING_RULE} />
          </>
        )}
      </Form>
      <ConfirmDialog
        open={stopping}
        onOpenChange={setStopping}
        tone="danger"
        title={t("feed.stopConfirm")}
        body={t("feed.stopBody")}
        confirmLabel={t("feed.stop")}
        describeError={(cause) => <TextView text={causeTextOf(cause as Cause.Cause<unknown>)} />}
        onConfirm={async () => {
          const exit = await save({ payload: { feeding: null } })
          if (Exit.isFailure(exit)) throw exit.cause
          onClose()
        }}
      />
    </Dialog>
  )
}

/** The dialog, once what it offers is read. */
const FeedDialog = ({
  feeding,
  onClose,
}: {
  readonly feeding: Feeding | null
  readonly onClose: () => void
}) => {
  const t = useT(KnowledgeMessages)
  const state = loadableOf(
    AsyncResult.all([useAtomValue(catalogAtom), useAtomValue(workspacesAtom)] as const),
  )
  if (state._tag === "Ready") {
    const [{ launchables }, workspaces] = state.value
    return (
      <FeedForm
        feeding={feeding}
        launchables={launchables}
        workspaces={workspaces}
        onClose={onClose}
      />
    )
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      size="lg"
      title={t("feed.title")}
    >
      <AsyncContent state={state} skeleton={<ListSkeleton rows={3} />} errorTitle={t("feed.error")}>
        {() => null}
      </AsyncContent>
    </Dialog>
  )
}

const STATUS = {
  on: { tone: "success", icon: CirclePlay, says: "feed.on" },
  paused: { tone: "neutral", icon: CirclePause, says: "feed.paused" },
  gone: { tone: "warning", icon: TriangleAlert, says: "feed.gone" },
} as const

/** How the base is fed by itself, on the home page. */
export const FeedingSection = ({ feeding }: { readonly feeding: Feeding | null }) => {
  const t = useT(KnowledgeMessages)
  const text = useText()
  const [open, setOpen] = useState(false)
  const catalog = useAtomValue(catalogAtom)
  const agent =
    feeding === null || !AsyncResult.isSuccess(catalog)
      ? undefined
      : keepersOf(catalog.value.launchables).find((one) => one.subject.name === feeding.agent)
  // Nothing starts without it: the server turned the rule off, or the core cannot launch it.
  const isGone = AsyncResult.isSuccess(catalog) && agent === undefined
  const status = feeding?.paused ? STATUS.paused : isGone ? STATUS.gone : STATUS.on
  return (
    <Section
      title={t("feed.section")}
      description={feeding === null ? t("feed.none") : undefined}
      actions={
        <Button size="sm" onClick={() => setOpen(true)}>
          {t(feeding === null ? "feed.setUp" : "feed.change")}
        </Button>
      }
    >
      {feeding === null ? null : (
        <p className="flex min-w-0 flex-wrap items-center gap-2 text-body text-secondary">
          <Badge tone={status.tone} icon={status.icon}>
            {t(status.says)}
          </Badge>
          <span className="min-w-0">
            {t("feed.summary", {
              agent: agent === undefined ? feeding.agent : text(agent.label),
              count: feeding.perDay,
            })}
          </span>
          {isGone ? <span className="basis-full">{t("feed.problem.agentGone")}</span> : null}
        </p>
      )}
      {open ? <FeedDialog feeding={feeding} onClose={() => setOpen(false)} /> : null}
    </Section>
  )
}
