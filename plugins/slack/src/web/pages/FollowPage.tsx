import { type Launchable, pageField, type Text, type Workspace } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  Combobox,
  ConfirmDialog,
  Field,
  Form,
  FormActionBar,
  FormSection,
  Input,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Select,
} from "@daive/sdk/ui"
import {
  AloneSwitch,
  catalogAtom,
  causeTextOf,
  GatherFields,
  hrefOf,
  loadableOf,
  navigate,
  type PageProps,
  pluginRoute,
  usePageContext,
  usePluginActive,
  workspacesAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { type Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Globe, Lock } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { SlackMessages } from "../../messages.ts"
import {
  channelRoute,
  channelSettingsRoute,
  type JoinedChannel,
  SlackPlugin,
  type WatchesView,
  type WatchView,
} from "../../shared/index.ts"
import { MissingWatch } from "../components/MissingWatch.tsx"
import { joinedAtom, removeWatchAtom, saveWatchAtom, watchesAtom } from "../data/slack.ts"
import {
  agentsOf,
  type Draft,
  draftOf,
  filledOf,
  foldersOf,
  isSameDraft,
  NEW_DRAFT,
  type Problem,
  problemsOf,
  settingsOf,
} from "../model/follow.ts"
import { channelLabel, nameOf } from "../model/watch.ts"

const LIST_ROUTE = pluginRoute(SlackPlugin.id, "/")
/** The agents' page that makes one from the template « Follow a channel », when Agents is there. */
const TEMPLATE_HREF = hrefOf(pluginRoute("agents", "/new?template=follow-channel"))

interface Around {
  readonly view: WatchesView
  readonly launchables: ReadonlyArray<Launchable>
  readonly workspaces: ReadonlyArray<Workspace>
  /** The channels I am in; `null` before Slack said it. */
  readonly joined: ReadonlyArray<JoinedChannel> | null
}

/** What is read of the channel and where it goes, in words. */
const WhereItGoes = ({ shared }: { readonly shared: boolean }) => {
  const t = useT(SlackMessages)
  return (
    <Banner tone="info">
      <h2 className="font-medium text-primary">{t("follow.where")}</h2>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-small">
        <li>{t("follow.where.read")}</li>
        {shared ? <li>{t("follow.where.shared")}</li> : null}
        <li>{t("follow.where.goes")}</li>
        <li>{t("follow.where.stays")}</li>
      </ul>
    </Banner>
  )
}

const StopFollowing = ({ channel, name }: { readonly channel: string; readonly name: string }) => {
  const t = useT(SlackMessages)
  const remove = useAtomSet(removeWatchAtom, { mode: "promiseExit" })
  const [asking, setAsking] = useState(false)
  return (
    <Section title={t("stop.title")} description={t("stop.help")}>
      <div>
        <Button variant="danger" onClick={() => setAsking(true)}>
          {t("stop.action")}
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="danger"
        title={t("stop.confirm", { channel: name })}
        body={t("stop.body")}
        confirmLabel={t("stop.action")}
        describeError={(cause) => <TextView text={causeTextOf(cause as Cause.Cause<unknown>)} />}
        onConfirm={async () => {
          const exit = await remove({ payload: { channel } })
          if (Exit.isFailure(exit)) throw exit.cause
          navigate(LIST_ROUTE)
        }}
      />
    </Section>
  )
}

const Follow = ({
  watch,
  around: { view, launchables, workspaces, joined },
}: {
  /** The channel whose settings these are; `null` for one more channel. */
  readonly watch: WatchView | null
  readonly around: Around
}): ReactNode => {
  const t = useT(SlackMessages)
  const text = useText()
  const hasAgents = usePluginActive("agents")
  const save = useAtomSet(saveWatchAtom, { mode: "promiseExit" })
  const [edited, setEdited] = useState<Draft | null>(null)
  const [tried, setTried] = useState(false)
  const [refusal, setRefusal] = useState<Text | null>(null)
  const [saving, setSaving] = useState(false)
  /** The channel I just followed: its settings open once it is among those I follow. */
  const [followed, setFollowed] = useState<string | null>(null)
  const isThere = followed !== null && view.watches.some((one) => one.channel === followed)
  useEffect(() => {
    if (isThere && followed !== null) navigate(channelSettingsRoute(followed), { replace: true })
  }, [isThere, followed])

  const agents = agentsOf(launchables)
  const base = watch === null ? NEW_DRAFT : draftOf(watch)
  const draft = filledOf(edited ?? base, agents, workspaces)
  const edit = (more: Partial<Draft>) => {
    setRefusal(null)
    setEdited({ ...draft, ...more })
  }
  const agent = agents.find((one) => one.subject.name === draft.agent)
  const folders = foldersOf(agent, workspaces)
  const problems = problemsOf(draft, agents, workspaces)
  // What I did not fill in yet is not said wrong before I try to save.
  const shown = problems.filter((one) => tried || !["channel", "agent", "workspace"].includes(one))
  const problemOf = (...of: ReadonlyArray<Problem>) => {
    const one = shown.find((problem) => of.includes(problem))
    return one === undefined ? undefined : t(`follow.problem.${one}`)
  }
  const submit = async () => {
    const settings = settingsOf(draft)
    if (saving) return
    setTried(true)
    if (settings === null || problems.length > 0) return
    setSaving(true)
    const exit = await save({ payload: settings })
    if (Exit.isFailure(exit)) {
      setSaving(false)
      return setRefusal(causeTextOf(exit.cause))
    }
    if (watch === null) return setFollowed(settings.channel)
    setSaving(false)
  }

  const place = joined?.find((one) => one.id === draft.channel)
  const name = watch === null ? null : nameOf(watch, place, undefined)
  const title = name === null ? t("follow.title") : t("follow.settingsOf", { channel: name })
  const taken = new Set(view.watches.map((one) => one.channel))
  const make = hasAgents ? (
    <Button size="sm" href={TEMPLATE_HREF}>
      {t("follow.agent.make")}
    </Button>
  ) : null
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={title}
          documentTitle={title}
          description={t("follow.intro")}
          breadcrumb={[
            { label: t("title"), href: hrefOf(LIST_ROUTE) },
            ...(watch === null || name === null
              ? []
              : [{ label: name, href: hrefOf(channelRoute(watch.channel)) }]),
          ]}
        />
      }
    >
      {watch === null ? null : (
        <Section
          title={t("follow.alone")}
          description={t("follow.alone.help")}
          className="max-w-[640px]"
        >
          <AloneSwitch owner={SlackPlugin.id} rule={watch.channel} />
        </Section>
      )}
      <Form aria-label={title} onSubmit={() => void submit()}>
        <FormSection id="what" title={t("follow.what")}>
          {watch !== null ? null : (
            <Field label={t("follow.channel")} error={problemOf("channel")}>
              {(ids) =>
                joined === null || joined.length === 0 ? (
                  <p id={ids.id} className="text-body text-secondary">
                    {t(joined === null ? "follow.channel.notReadYet" : "follow.channel.none")}
                  </p>
                ) : (
                  <Combobox<string>
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    placeholder={t("follow.channel.pick")}
                    value={draft.channel}
                    onChange={(channel) => edit({ channel })}
                    options={joined.map((one) => ({
                      value: one.id,
                      label: channelLabel(one),
                      icon: one.private ? Lock : one.shared ? Globe : undefined,
                      description: one.shared
                        ? t("message.shared")
                        : one.private
                          ? t("message.private")
                          : undefined,
                      disabledReason: taken.has(one.id) ? t("follow.channel.already") : undefined,
                    }))}
                  />
                )
              }
            </Field>
          )}
          <Field
            label={t("follow.agent")}
            help={t("follow.agent.help")}
            error={problemOf("agent", "agentGone")}
            warning={
              agent !== undefined && agent.issues.length > 0 ? t("follow.agent.issues") : undefined
            }
          >
            {(ids) => (
              <div className="flex flex-wrap items-center gap-2">
                {agents.length === 0 ? (
                  <p id={ids.id} className="text-body text-secondary">
                    {t("follow.agent.none")}
                  </p>
                ) : (
                  <Select<string>
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    className="w-72"
                    placeholder={t("follow.agent.pick")}
                    value={agent === undefined ? null : draft.agent}
                    onChange={(next) => edit({ agent: next })}
                    options={agents.map((one) => ({
                      value: one.subject.name,
                      label: text(one.label),
                    }))}
                  />
                )}
                {make}
              </div>
            )}
          </Field>
          <Field
            label={t("follow.folder")}
            help={t("follow.folder.help")}
            error={problemOf("workspace", "workspaceGone")}
          >
            {(ids) =>
              folders.length === 0 ? (
                <p id={ids.id} className="text-body text-secondary">
                  {t("follow.folder.none")}
                </p>
              ) : (
                <Select<string>
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  className="w-72"
                  placeholder={t("follow.folder.pick")}
                  value={folders.some((one) => one.id === draft.workspace) ? draft.workspace : null}
                  onChange={(workspace) => edit({ workspace })}
                  options={folders.map((one) => ({ value: one.id, label: one.name }))}
                />
              )
            }
          </Field>
        </FormSection>
        <FormSection id="when" title={t("follow.when")}>
          <GatherFields
            value={{ quietMs: draft.quietMs, atMostMs: draft.atMostMs }}
            onChange={edit}
          />
          <Field
            label={t("follow.perDay")}
            help={t("follow.perDay.help")}
            error={problemOf("perDay")}
          >
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                inputMode="numeric"
                className="w-44"
                value={draft.perDay}
                onChange={(event) => edit({ perDay: event.target.value })}
                trailing={
                  <span className="text-small text-tertiary">{t("follow.perDay.unit")}</span>
                }
              />
            )}
          </Field>
        </FormSection>
        <WhereItGoes shared={place?.shared === true} />
        <FormActionBar
          persistent
          dirty={edited !== null && !isSameDraft(draft, base)}
          pending={saving}
          saveWhenClean={watch === null}
          saveLabel={t(watch === null ? "follow.submit" : "follow.save")}
          idleHint={watch === null ? t("follow.hint") : undefined}
          issueCount={shown.length}
          error={refusal === null ? undefined : <TextView text={refusal} />}
          onSave={() => void submit()}
          onDiscard={() => {
            setEdited(null)
            setTried(false)
            setRefusal(null)
          }}
          closeHref={hrefOf(watch === null ? LIST_ROUTE : channelRoute(watch.channel))}
          closeLabel={t(watch === null ? "follow.close" : "follow.see")}
        />
      </Form>
      {watch === null || name === null ? null : (
        <StopFollowing channel={watch.channel} name={name} />
      )}
    </Page>
  )
}

/**
 * `/follow`: one more channel to follow. `/channel/<id>/settings`: how I follow one, whether it
 * starts alone, and the way to stop.
 */
export const FollowPage = ({ params }: PageProps): ReactNode => {
  const id = params.id
  const t = useT(SlackMessages)
  usePageContext({
    owner: SlackPlugin.id,
    kind: "page",
    fields: { page: pageField.technical(id === undefined ? "follow" : "channel settings") },
  })
  const state = loadableOf(
    AsyncResult.all([
      useAtomValue(watchesAtom),
      useAtomValue(catalogAtom),
      useAtomValue(workspacesAtom),
      useAtomValue(joinedAtom),
    ] as const),
  )
  const value =
    state._tag === "Ready"
      ? state.value
      : state._tag === "Failed"
        ? state.previous?.value
        : undefined
  if (value === undefined) {
    return (
      <Page
        header={
          <PageHeader
            size="detail"
            title={t("follow.title")}
            documentTitle={t("follow.title")}
            breadcrumb={[{ label: t("title"), href: hrefOf(LIST_ROUTE) }]}
          />
        }
      >
        <AsyncContent
          state={state}
          skeleton={<ListSkeleton rows={6} />}
          errorTitle={t("follow.error")}
        >
          {() => null}
        </AsyncContent>
      </Page>
    )
  }
  const [view, { launchables }, workspaces, joined] = value
  const around = { view, launchables, workspaces, joined }
  if (id === undefined) return <Follow key="new" watch={null} around={around} />
  const watch = view.watches.find((one) => one.channel === id)
  if (watch === undefined) return <MissingWatch id={id} view={view} />
  return <Follow key={id} watch={watch} around={around} />
}
