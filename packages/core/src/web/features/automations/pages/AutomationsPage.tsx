import { type AutomationsView, type Firing, pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  Card,
  EmptyState,
  IconButton,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Select,
} from "@daive/sdk/ui"
import {
  DryRunsTab,
  hrefOf,
  loadableOf,
  navigate,
  routeOf,
  usePageContext,
  usePath,
  useQuery,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowRight, Hand, History, Pause, Play, Plus, Settings, X, Zap } from "lucide-react"
import type { ReactNode } from "react"
import { preferencesAtom } from "../../settings/index.ts"
import { usePause } from "../components/AutomationLimits.tsx"
import { FiringRow } from "../components/FiringRow.tsx"
import { RuleItem, ruleRoute } from "../components/RuleItem.tsx"
import { type AutomationWords, useAutomationWords } from "../components/useAutomationWords.ts"
import { useTargetLabels } from "../components/useTargetLabels.ts"
import { approvalCountAtom, automationsAtom } from "../data/automations.ts"
import { AutomationsWebMessages } from "../messages.ts"
import { NEW_RULE_ID } from "../model/editor.ts"
import {
  firingRulesOf,
  firingsOfRule,
  historyOf,
  isUnknownRule,
  lastFiringsOf,
  rulesByOwner,
} from "../model/rules.ts"

/** How many firings of the history are shown. */
const HISTORY_SHOWN = 50

const ALL = "*"

const SETTINGS = "/settings/automations"

/** The queue, where the runs of the automations wait. */
const RUNS = "/runs"

/** Firings as a list in a card, named by `label`. */
const FiringList = ({
  label,
  firings,
  words,
  labels,
}: {
  readonly label: string
  readonly firings: ReadonlyArray<Firing>
  readonly words: AutomationWords
  readonly labels: ReadonlyMap<string, string>
}) => (
  <Card padding="none">
    <ul aria-label={label} className="flex flex-col divide-y divide-subtle">
      {firings.map((firing) => (
        <li key={firing.id}>
          <FiringRow firing={firing} words={words} labels={labels} />
        </li>
      ))}
    </ul>
  </Card>
)

/**
 * How many runs of the automations wait for my go-ahead, and a link to the queue where they wait;
 * nothing when none does.
 */
const WaitingLine = () => {
  const t = useT(AutomationsWebMessages)
  const count = useAtomValue(approvalCountAtom)
  if (count === null || count === 0) return null
  return (
    <Banner
      tone="waiting"
      icon={Hand}
      actions={
        <Button variant="secondary" size="sm" icon={ArrowRight} href={hrefOf(RUNS)}>
          {t("waiting.open")}
        </Button>
      }
    >
      {t("waiting.count", { count })} {t("waiting.help")}
    </Banner>
  )
}

/** My automations, then the plugins' rules when there are some. */
const RulesSections = ({
  view,
  words,
}: {
  readonly view: AutomationsView
  readonly words: AutomationWords
}) => {
  const t = useT(AutomationsWebMessages)
  const { mine, plugins } = rulesByOwner(view.rules)
  const last = lastFiringsOf(view.firings)
  return (
    <>
      <Section title={t("rules.title")} count={mine.length} description={t("rules.help")}>
        {mine.length === 0 ? (
          <EmptyState
            icon={Zap}
            title={t("rules.empty")}
            description={t("rules.emptyHelp")}
            size="section"
            primary={
              <Button variant="primary" size="sm" icon={Plus} href={hrefOf(ruleRoute(NEW_RULE_ID))}>
                {t("page.new")}
              </Button>
            }
          />
        ) : (
          <Card padding="none">
            <ul aria-label={t("rules.title")} className="flex flex-col divide-y divide-subtle">
              {mine.map((rule) => (
                <RuleItem
                  key={rule.id}
                  rule={rule}
                  last={last.get(`${rule.owner}/${rule.id}`)}
                  words={words}
                />
              ))}
            </ul>
          </Card>
        )}
      </Section>
      {plugins.length === 0 ? null : (
        <Section
          title={t("rules.pluginsTitle")}
          count={plugins.length}
          description={t("rules.pluginsHelp")}
        >
          <Card padding="none">
            <ul
              aria-label={t("rules.pluginsTitle")}
              className="flex flex-col divide-y divide-subtle"
            >
              {plugins.map((rule) => (
                <RuleItem
                  key={`${rule.owner}/${rule.id}`}
                  rule={rule}
                  last={last.get(`${rule.owner}/${rule.id}`)}
                  words={words}
                />
              ))}
            </ul>
          </Card>
        </Section>
      )}
    </>
  )
}

/** What came of the other firings, the latest first, with why each one did not launch. */
const HistorySection = ({
  history,
  words,
  labels,
  filter,
}: {
  /** The history in order (`historyOf`). */
  readonly history: ReadonlyArray<Firing>
  readonly words: AutomationWords
  readonly labels: ReadonlyMap<string, string>
  readonly filter: ReactNode
}) => {
  const t = useT(AutomationsWebMessages)
  return (
    <Section title={t("history.title")} count={history.length} description={t("history.help")}>
      <div className="flex flex-col gap-3">
        {filter}
        {history.length === 0 ? (
          <EmptyState icon={History} title={t("history.empty")} size="inline" />
        ) : (
          <>
            <FiringList
              label={t("history.title")}
              firings={history.slice(0, HISTORY_SHOWN)}
              words={words}
              labels={labels}
            />
            {history.length > HISTORY_SHOWN ? (
              <p className="text-small text-secondary">
                {t("history.more", { count: history.length - HISTORY_SHOWN })}
              </p>
            ) : null}
          </>
        )}
      </div>
    </Section>
  )
}

/**
 * What the page shows once the automations are read: the rules and the history; or that
 * the rule `?rule=` names is not known. The labels of the targets shown are read here, once for
 * all the rows.
 */
const AutomationsBody = ({
  view,
  rule,
  words,
  filter,
  onClear,
}: {
  readonly view: AutomationsView
  readonly rule: string | null
  readonly words: AutomationWords
  readonly filter: ReactNode
  readonly onClear: () => void
}) => {
  const t = useT(AutomationsWebMessages)
  const firings = firingsOfRule(view.firings, rule)
  const history = historyOf(firings)
  const labels = useTargetLabels(history.slice(0, HISTORY_SHOWN))
  if (rule !== null && isUnknownRule(rule, view.rules, view.firings)) {
    return (
      <EmptyState
        icon={Zap}
        title={t("rule.notFound")}
        description={t("rule.notFoundHelp", { rule })}
        size="section"
        primary={
          <Button variant="secondary" size="sm" icon={X} onClick={onClear}>
            {t("history.clear")}
          </Button>
        }
      />
    )
  }
  // One rule's page: its dry runs first.
  const shown =
    rule === null ? undefined : view.rules.find((one) => `${one.owner}/${one.id}` === rule)
  const firstEvent = shown?.on[0]
  return (
    <div className="flex flex-col gap-10">
      {shown === undefined ? null : (
        <DryRunsTab
          owner={shown.owner}
          rule={shown.id}
          eventLabel={
            firstEvent === undefined ? undefined : (words.event(firstEvent) ?? firstEvent)
          }
        />
      )}
      <RulesSections view={view} words={words} />
      <HistorySection history={history} words={words} labels={labels} filter={filter} />
    </div>
  )
}

/**
 * `#/automations`: how many of their runs wait for my go-ahead (a link to the queue, where they
 * wait), my automations (on or off, how they start, their events, what they launch, their last
 * firing), the rules plugins saved, and the history with why each firing did not launch;
 * `?rule=<owner>/<id>` shows one rule's firings.
 * The pause is in the header; the limits are in Settings › Automations.
 */
const AutomationsPage = () => {
  const t = useT(AutomationsWebMessages)
  const path = usePath()
  const query = useQuery()
  const automations = useAtomValue(automationsAtom)
  const preferences = useAtomValue(preferencesAtom)
  const words = useAutomationWords()
  const pause = usePause(AsyncResult.isSuccess(preferences) ? preferences.value : null)
  const rule = query.get("rule")
  const view = AsyncResult.isSuccess(automations) ? automations.value : null
  const approvals = useAtomValue(approvalCountAtom)
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("automations"),
      rules: pageField.technical(view?.rules.length ?? null),
      waiting: pageField.technical(approvals),
      rule: pageField.technical(rule),
      paused: pageField.technical(
        AsyncResult.isSuccess(preferences) ? preferences.value.automations.paused : null,
      ),
    },
  })
  const withRule = (next: string | null) => {
    const params = new URLSearchParams(query)
    if (next === null) params.delete("rule")
    else params.set("rule", next)
    const search = params.toString()
    navigate(`${routeOf(path)}${search === "" ? "" : `?${search}`}`, { replace: true })
  }
  const filterOf = (firings: ReadonlyArray<Firing>) => {
    const rules = firingRulesOf(firings)
    if (rules.length < 2 && rule === null) return null
    const current = view?.rules.find((one) => `${one.owner}/${one.id}` === rule)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Select<string>
          aria-label={t("history.filter")}
          size="sm"
          icon={Zap}
          value={rule ?? ALL}
          onChange={(value) => withRule(value === ALL ? null : value)}
          options={[
            { value: ALL, label: t("history.all") },
            ...rules.map(({ key, name }) => ({
              value: key,
              label: view?.rules.find((one) => `${one.owner}/${one.id}` === key)?.name ?? name,
            })),
            ...(rule !== null && !rules.some((one) => one.key === rule)
              ? [{ value: rule, label: current?.name ?? rule }]
              : []),
          ]}
          className="w-64"
        />
        {rule === null ? null : (
          <Button variant="ghost" size="sm" icon={X} onClick={() => withRule(null)}>
            {t("history.clear")}
          </Button>
        )}
      </div>
    )
  }
  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <>
              <IconButton
                icon={Settings}
                variant="secondary"
                label={t("page.limits")}
                href={hrefOf(SETTINGS)}
              />
              <Button
                variant="secondary"
                icon={pause.paused ? Play : Pause}
                pending={pause.pending}
                disabled={!AsyncResult.isSuccess(preferences)}
                onClick={() => void pause.set(!pause.paused)}
              >
                {pause.paused ? t("page.resume") : t("page.pause")}
              </Button>
              <Button variant="primary" icon={Plus} href={hrefOf(ruleRoute(NEW_RULE_ID))}>
                {t("page.new")}
              </Button>
            </>
          }
        />
      }
    >
      <div className="flex flex-col gap-8">
        {pause.paused ? (
          <Banner tone="warning" icon={Pause}>
            {t("page.paused")}
          </Banner>
        ) : null}
        <WaitingLine />
        <AsyncContent
          state={loadableOf(automations)}
          skeleton={<ListSkeleton rows={4} />}
          errorTitle={t("page.readFailed")}
          isEmpty={(value) =>
            rule === null && value.rules.length === 0 && value.firings.length === 0
          }
          empty={
            <EmptyState
              icon={Zap}
              size="hero"
              title={t("page.empty")}
              description={t("page.emptyHelp")}
              primary={
                <Button variant="primary" icon={Plus} href={hrefOf(ruleRoute(NEW_RULE_ID))}>
                  {t("page.new")}
                </Button>
              }
            />
          }
        >
          {(value) => (
            <AutomationsBody
              view={value}
              rule={rule}
              words={words}
              filter={filterOf(value.firings)}
              onClear={() => withRule(null)}
            />
          )}
        </AsyncContent>
      </div>
    </Page>
  )
}

export default AutomationsPage
