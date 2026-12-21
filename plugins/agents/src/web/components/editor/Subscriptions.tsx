import {
  type EventKind,
  eventGrammar,
  type Issue,
  parseFilter,
  type TargetKindInfo,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Field, IconButton, Input, Select, Skeleton, Textarea } from "@daive/sdk/ui"
import { OfferAloneSwitch } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Plus, TriangleAlert, X } from "lucide-react"
import { AgentMessages } from "../../../messages.ts"
import { SUBSCRIPTION_LIMITS, type Subscription } from "../../../shared/document.ts"
import { listenOf, type OfferableAgent, subscriptionProblems } from "../../../shared/issues.ts"
import { agentsAtom, kindsKey, subscribableEventsAtom } from "../../data/atoms.ts"
import {
  addSubscription,
  removeSubscription,
  subscriptionsOf,
  updateSubscription,
} from "../../model/editor.ts"
import { kindWords } from "../labels.ts"
import { Anchor, EMPTY_BOX, Hint, Issues } from "./parts.tsx"
import { RehearsalView } from "./Rehearsal.tsx"
import type { SectionProps } from "./Sections.tsx"

/** The placeholders every event gives, before its own fields. */
const ALWAYS = ["target", "at"] as const

/** The issues whose path starts with `at`. */
const issuesUnder = (issues: ReadonlyArray<Issue>, at: string) =>
  issues.filter((issue) => issue.at === at || (issue.at ?? "").startsWith(`${at}.`))

/** The kind of target `entity` in my words, singular and lower case. */
const useKindName = (kinds: ReadonlyArray<TargetKindInfo>) => {
  const text = useText()
  return (entity: string) => {
    const info = kinds.find((one) => one.kind === entity)
    return (info === undefined ? kindWords(entity) : text(info.label)).toLowerCase()
  }
}

/** One subscription: its event, its filter, what Claude reads, and the agent it offers. */
const SubscriptionRow = ({
  subscription,
  index,
  events,
  agents,
  problems,
  props,
}: {
  readonly subscription: Subscription
  readonly index: number
  readonly events: ReadonlyArray<EventKind>
  readonly agents: ReadonlyArray<OfferableAgent>
  readonly problems: ReadonlyArray<Issue>
  readonly props: SectionProps
}) => {
  const t = useT(AgentMessages)
  const text = useText()
  const kindName = useKindName(props.kinds)
  const { draft, change, issues } = props
  const at = `subscriptions.${index}`
  const kind = events.find((one) => one.name === subscription.on)
  const label = kind === undefined ? subscription.on : text(kind.label)
  const fields = kind === undefined ? [] : eventGrammar(kind).fields.map((field) => field.name)
  const placeholders = [...ALWAYS, ...(kind === undefined ? [] : Object.keys(kind.data.record))]
  const offerable = agents.filter(
    (agent) =>
      agent.name !== draft.document.name &&
      (kind?.entity === undefined ||
        agent.bindings.some((one) => one.kind === "*" || one.kind === kind.entity)),
  )
  const offerOptions = [
    { value: "", label: t("subscription.noOffer") },
    ...offerable.map((agent) => ({ value: agent.name, label: agent.name })),
    ...(subscription.offer === undefined || offerable.some((a) => a.name === subscription.offer)
      ? []
      : [{ value: subscription.offer, label: subscription.offer }]),
  ]
  const eventOptions = [
    ...events.map((one) => ({ value: one.name, label: text(one.label) })),
    ...(kind === undefined && subscription.on !== ""
      ? [{ value: subscription.on, label: t("subscription.unknownEvent") }]
      : []),
  ]
  const shapeIssues = [...issues.entries()].flatMap(([path, found]) =>
    path === at || path.startsWith(`${at}.`) ? found : [],
  )
  const off = [...problems, ...shapeIssues]
  return (
    <Anchor
      field={at}
      className="flex flex-col gap-3 rounded-xl border border-subtle bg-surface px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-small font-medium text-secondary">{t("subscription.when")}</span>
        <Select
          size="sm"
          className="min-w-48"
          aria-label={t("subscription.whenOf", { n: index + 1 })}
          value={subscription.on === "" ? null : subscription.on}
          options={eventOptions}
          invalid={problems.some((issue) => issue.at === `${at}.on`)}
          onChange={(on) => change(updateSubscription(draft, index, { on }), `${at}.on`)}
        />
        {kind?.entity === undefined ? null : (
          <span className="text-small text-secondary">
            {t("subscription.onKind", { kind: kindName(kind.entity) })}
          </span>
        )}
        <span className="flex-1" />
        <IconButton
          size="sm"
          icon={X}
          label={t("subscription.removeOf", { event: label })}
          onClick={() => change(removeSubscription(draft, index), "subscriptions")}
        />
      </div>
      <Field
        label={t("subscription.where")}
        help={
          fields.length === 0
            ? t("subscription.noField")
            : t("subscription.fields", { fields: fields.join(", ") })
        }
      >
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            className="font-mono"
            placeholder={t("subscription.wherePlaceholder")}
            disabled={fields.length === 0 && (subscription.where ?? "") === ""}
            value={subscription.where ?? ""}
            invalid={problems.some((issue) => issue.at === `${at}.where`)}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) =>
              change(updateSubscription(draft, index, { where: event.target.value }), `${at}.where`)
            }
          />
        )}
      </Field>
      <Field label={t("subscription.say")}>
        {(ids) => (
          <div className="flex flex-col gap-1.5">
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              autosize={{ minRows: 2, maxRows: 8 }}
              maxLength={SUBSCRIPTION_LIMITS.say}
              value={subscription.say}
              invalid={off.some((issue) => issue.at === `${at}.say`)}
              onChange={(event) =>
                change(updateSubscription(draft, index, { say: event.target.value }), `${at}.say`)
              }
            />
            <div className="flex flex-wrap items-center gap-1.5 text-small text-secondary">
              <span>{t("subscription.insert")}</span>
              {placeholders.map((name) => (
                <Button
                  key={name}
                  size="sm"
                  variant="ghost"
                  className="font-mono"
                  onClick={() => {
                    const say = subscription.say
                    const glue = say === "" || /\s$/.test(say) ? "" : " "
                    change(
                      updateSubscription(draft, index, { say: `${say}${glue}{{ ${name} }}` }),
                      `${at}.say`,
                    )
                  }}
                >
                  {name}
                </Button>
              ))}
            </div>
          </div>
        )}
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-small font-medium text-secondary">{t("subscription.offer")}</span>
        <Select
          size="sm"
          className="min-w-48"
          aria-label={t("subscription.offer")}
          value={subscription.offer ?? ""}
          options={offerOptions}
          invalid={problems.some((issue) => issue.at === `${at}.offer`)}
          onChange={(offer) => change(updateSubscription(draft, index, { offer }), `${at}.offer`)}
        />
      </div>
      {subscription.offer === undefined || off.length > 0 ? null : (
        // Whether Claude may start it without a card is mine, kept on this machine: the core's.
        <OfferAloneSwitch
          listener={{ kind: "agent", name: draft.document.name }}
          listen={listenOf(subscription)}
        />
      )}
      <RehearsalView
        agent={draft.document.name}
        index={index}
        subscription={subscription}
        kind={kind}
        kindName={kind?.entity === undefined ? "" : kindName(kind.entity)}
        filterReads={
          kind === undefined ||
          parseFilter(eventGrammar(kind), subscription.where ?? "")._tag !== "Error"
        }
      />
      {off.length === 0 ? null : (
        <div className="flex flex-col gap-1">
          <Issues issues={off} />
          <p className="flex items-center gap-1.5 text-small text-warning">
            <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
            <span>{t("subscription.off")}</span>
          </p>
        </div>
      )}
    </Anchor>
  )
}

/**
 * « When something happens »: the events on what the agent works on that Claude hears while one
 * of its sessions is active, each with a filter, what Claude reads, and an agent it may offer.
 * The events are those the plugins tell about the kinds it is bound to (`ListSubscribableEvents`);
 * a subscription that names something the project does not have says why, and is not listened to.
 */
export const SubscriptionsSection = (props: SectionProps) => {
  const t = useT(AgentMessages)
  const kindName = useKindName(props.kinds)
  const { draft, change } = props
  const document = draft.document
  const bound = document.bindings.map((binding) => binding.kind)
  const result = useAtomValue(subscribableEventsAtom(kindsKey(bound)))
  const agentsResult = useAtomValue(agentsAtom)
  const subscriptions = subscriptionsOf(document)
  const full = subscriptions.length >= SUBSCRIPTION_LIMITS.perAgent

  if (bound.length === 0) {
    return (
      <Anchor field="subscriptions" className="flex flex-col gap-3">
        <p className={EMPTY_BOX}>{t("subscription.noBinding")}</p>
        <div>
          <Button variant="secondary" icon={Plus} disabled>
            {t("subscription.add")}
          </Button>
        </div>
      </Anchor>
    )
  }
  const events = AsyncResult.isSuccess(result) ? result.value : []
  const loading = AsyncResult.isInitial(result) || (result.waiting && events.length === 0)
  const agents: ReadonlyArray<OfferableAgent> = AsyncResult.isSuccess(agentsResult)
    ? agentsResult.value.flatMap((entry) =>
        entry.document === null
          ? []
          : [{ name: entry.document.name, bindings: entry.document.bindings }],
      )
    : []
  // Judged once the events and my agents are read: before, nothing is said wrong.
  const problems =
    AsyncResult.isSuccess(result) && AsyncResult.isSuccess(agentsResult)
      ? subscriptionProblems(document, agents, events)
      : []
  const named = bound.map((kind) => (kind === "*" ? t("subscription.anyKind") : kindName(kind)))

  return (
    <Anchor field="subscriptions" className="flex flex-col gap-3">
      <Hint>{t("subscription.nextRuns")}</Hint>
      {loading ? (
        <div aria-busy className="flex flex-col gap-2">
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-56" />
        </div>
      ) : AsyncResult.isFailure(result) ? (
        <p role="alert" className="flex items-center gap-1.5 text-small text-danger">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
          <span>{t("subscription.failed")}</span>
        </p>
      ) : events.length === 0 ? (
        <p className={EMPTY_BOX}>{t("subscription.noKinds", { kinds: named.join(", ") })}</p>
      ) : subscriptions.length === 0 ? (
        <p className={EMPTY_BOX}>{t("subscription.none")}</p>
      ) : null}
      {subscriptions.map((subscription, index) => (
        <SubscriptionRow
          // The rows have no key of their own: a removal redraws those after it.
          key={index}
          subscription={subscription}
          index={index}
          events={events}
          agents={agents}
          problems={issuesUnder(problems, `subscriptions.${index}`)}
          props={props}
        />
      ))}
      <div className="flex items-center justify-between gap-3">
        <Button
          variant="secondary"
          icon={Plus}
          disabled={full || events.length === 0}
          onClick={() => change(addSubscription(draft, events[0]?.name ?? ""), "subscriptions")}
        >
          {t("subscription.add")}
        </Button>
        {subscriptions.length === 0 ? null : (
          <span className="text-small text-tertiary tabular-nums">
            {t("subscription.count", {
              count: subscriptions.length,
              max: SUBSCRIPTION_LIMITS.perAgent,
            })}
          </span>
        )}
      </div>
      <Issues issues={props.issues.get("subscriptions")} />
    </Anchor>
  )
}
