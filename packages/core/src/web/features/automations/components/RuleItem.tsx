import { type Firing, type Rule, type RuleView, seenOf, whenText } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Badge,
  Button,
  Chip,
  RelativeTime,
  StatusBadge,
  Switch,
  TwoStepButton,
  toast,
} from "@daive/sdk/ui"
import { causeTextOf, GoLiveDialog, hrefOf, SightChanges, usePaceWords } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import {
  CircleCheck,
  CircleOff,
  FlaskConical,
  History,
  Hourglass,
  OctagonAlert,
  Pencil,
  PlugZap,
  Rocket,
  Trash2,
  Zap,
  ZapOff,
} from "lucide-react"
import { type ReactNode, type RefObject, useId, useRef, useState } from "react"
import {
  allowAloneAtom,
  deleteRuleAtom,
  dryRunRuleAtom,
  saveRuleAtom,
} from "../data/automations.ts"
import { AutomationsWebMessages } from "../messages.ts"
import { specOfRule } from "../model/editor.ts"
import {
  conditionLinesOf,
  firingStatusKey,
  isMine,
  ownerGoneOf,
  pluginEditorOf,
  ruleConditionsOf,
  ruleNameOf,
  standingKey,
} from "../model/rules.ts"
import { runRoute } from "./FiringRow.tsx"
import { FIRING_LOOKS, STANDING_ICONS } from "./looks.ts"
import type { AutomationWords } from "./useAutomationWords.ts"

/** The page where a rule of mine is edited. */
export const ruleRoute = (id: string) => `/automations/${encodeURIComponent(id)}`

/** The Automations page with the history of one rule (`<owner>/<id>`) only. */
export const ruleHistoryRoute = (key: string) => `/automations?rule=${encodeURIComponent(key)}`

/** Facts as a two-column list: what each is, then its value. */
const Facts = ({ children }: { readonly children: ReactNode }) => (
  <dl className="grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 text-small">
    {children}
  </dl>
)

const Fact = ({ term, children }: { readonly term: ReactNode; readonly children: ReactNode }) => (
  <div className="contents">
    <dt className="text-tertiary">{term}</dt>
    <dd className="flex min-w-0 flex-wrap items-center gap-1.5 text-secondary">{children}</dd>
  </div>
)

/** Its events, each by its label, its name in mono when Daive does not know its kind. */
const EventChips = ({
  on,
  words,
}: {
  readonly on: ReadonlyArray<string>
  readonly words: AutomationWords
}) => (
  <>
    {on.map((name) => {
      const label = words.event(name)
      return label === null ? (
        <Chip key={name} mono>
          {name}
        </Chip>
      ) : (
        <Chip key={name} title={name}>
          {label}
        </Chip>
      )
    })}
  </>
)

/** What a rule launches: the action by its label and its kind, its name in mono when it is gone. */
const SubjectWords = ({
  rule,
  words,
}: {
  readonly rule: Rule
  readonly words: AutomationWords
}) => {
  const t = useT(AutomationsWebMessages)
  const label = words.subject(rule.subject)
  return label === null ? (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="font-mono text-mono-sm text-primary">{`${rule.subject.kind}:${rule.subject.name}`}</span>
      <span className="text-tertiary">{t("rule.actionGone")}</span>
    </span>
  ) : (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="text-primary">{label}</span>
      <Badge>{words.kind(rule.subject.kind)}</Badge>
    </span>
  )
}

/** Its last firing: what came of it, when, and its run. */
const LastFiring = ({ last }: { readonly last: Firing | undefined }) => {
  const t = useT(AutomationsWebMessages)
  if (last === undefined) return <>{t("rule.neverFired")}</>
  const look = FIRING_LOOKS[last.status]
  return (
    <>
      <StatusBadge
        tone={look.tone}
        icon={look.icon}
        label={t(firingStatusKey(last.status))}
        spinning={last.status === "launching"}
      />
      <RelativeTime at={last.at} />
      {last.gathered === undefined ? null : (
        <span>{t("firing.gathered", { count: last.gathered })}</span>
      )}
      {last.run === null ? null : (
        <a href={hrefOf(runRoute(last.run))} className="text-link hover:underline">
          {t("firing.seeRun")}
        </a>
      )}
    </>
  )
}

/**
 * On or off, at once: a rule of mine saved again with `enabled` flipped, my yes to its starting
 * alone kept as it was (`enabled` is not part of what I saw).
 */
const EnabledSwitch = ({ rule }: { readonly rule: Rule }) => {
  const t = useT(AutomationsWebMessages)
  const save = useAtomSet(saveRuleAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState<boolean | null>(null)
  const toggle = async (enabled: boolean) => {
    setPending(enabled)
    const exit = await save({ payload: { rule: { ...specOfRule(rule), enabled } } })
    setPending(null)
    if (Exit.isFailure(exit))
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
  }
  return (
    <Switch
      checked={pending ?? rule.enabled}
      pending={pending !== null}
      onChange={(enabled) => void toggle(enabled)}
      label={t("rule.enabledNamed", { name: ruleNameOf(rule) })}
      labelHidden
    />
  )
}

/** "Delete", asked twice: the rule goes, its firings that wait are dismissed with it. */
const DeleteButton = ({ rule }: { readonly rule: Rule }) => {
  const t = useT(AutomationsWebMessages)
  const remove = useAtomSet(deleteRuleAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const onConfirm = async () => {
    setPending(true)
    const exit = await remove({ payload: { id: rule.id } })
    setPending(false)
    if (Exit.isSuccess(exit))
      toast({ tone: "success", title: t("rule.deleted", { name: ruleNameOf(rule) }) })
    else toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
  }
  return (
    <TwoStepButton
      label={t("rule.delete")}
      confirmLabel={t("rule.confirmDelete")}
      icon={Trash2}
      iconOnly
      size="sm"
      pending={pending}
      onConfirm={() => void onConfirm()}
    />
  )
}

/**
 * « Let it start alone again », under what changed since my yes: my yes on what it would start
 * alone now, as the page draws it. Done, the focus goes to the rule's title and the page says it.
 */
const AgainButton = ({
  rule,
  title,
  onAllowed,
}: {
  readonly rule: RuleView
  readonly title: RefObject<HTMLHeadingElement | null>
  readonly onAllowed: () => void
}) => {
  const t = useT(AutomationsWebMessages)
  const allow = useAtomSet(allowAloneAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const sight = rule.sight
  if (sight === null) return null
  const again = async () => {
    setPending(true)
    const exit = await allow({ payload: { owner: rule.owner, rule: rule.id, seen: seenOf(sight) } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
      return
    }
    onAllowed()
    title.current?.focus()
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={Zap}
      pending={pending}
      aria-label={t("changed.againNamed", { name: ruleNameOf(rule) })}
      onClick={() => void again()}
    >
      {t("changed.again")}
    </Button>
  )
}

/** "Go live", for a rule that starts as a dry run: its proofs, then how it starts from now on. */
const GoLiveButton = ({ rule }: { readonly rule: RuleView }) => {
  const t = useT(AutomationsWebMessages)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        icon={Rocket}
        aria-label={t("rule.goLiveNamed", { name: ruleNameOf(rule) })}
        onClick={() => setOpen(true)}
      >
        {t("rule.goLive")}
      </Button>
      <GoLiveDialog owner={rule.owner} rule={rule.id} open={open} onOpenChange={setOpen} />
    </>
  )
}

/** "Dry run again", without a confirmation: the careful way. */
const DryRunAgainButton = ({ rule }: { readonly rule: RuleView }) => {
  const t = useT(AutomationsWebMessages)
  const again = useAtomSet(dryRunRuleAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const name = ruleNameOf(rule)
  const onClick = async () => {
    setPending(true)
    const exit = await again({ payload: { owner: rule.owner, rule: rule.id } })
    setPending(false)
    if (Exit.isSuccess(exit)) toast({ tone: "info", title: t("rule.dryRunAgainDone", { name }) })
    else toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
  }
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={FlaskConical}
      pending={pending}
      aria-label={t("rule.dryRunAgainNamed", { name })}
      onClick={() => void onClick()}
    >
      {t("rule.dryRunAgain")}
    </Button>
  )
}

/**
 * One rule: on or off, how it starts, its events, its conditions, how it paces its starts
 * and what it holds now, what it launches, its last firing. Mine are switched, edited and deleted here; a plugin's is read here and edited in its
 * plugin, while that plugin is active.
 */
export const RuleItem = ({
  rule,
  last,
  words,
}: {
  readonly rule: RuleView
  readonly last: Firing | undefined
  readonly words: AutomationWords
}) => {
  const t = useT(AutomationsWebMessages)
  const text = useText()
  const titleId = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [told, setTold] = useState("")
  const name = ruleNameOf(rule)
  const mine = isMine(rule)
  const conditions = conditionLinesOf(ruleConditionsOf(rule), words.conditions)
  const pace = usePaceWords()(rule)
  const held = rule.held ?? 0
  const editor = mine ? ruleRoute(rule.id) : pluginEditorOf(rule, words.activePlugins)
  const Icon = rule.enabled ? Zap : ZapOff
  const StandingIcon = STANDING_ICONS[rule.standing]
  const fellBack = rule.fellBack ?? null
  const ownerGone = ownerGoneOf(rule, words.activePlugins)
  return (
    <li
      data-testid="automation-rule"
      aria-labelledby={titleId}
      className="flex min-w-0 items-start gap-3 px-4 py-3"
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-tertiary" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3
            id={titleId}
            ref={titleRef}
            tabIndex={-1}
            className="min-w-0 truncate text-body font-medium text-primary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus"
          >
            {editor === undefined ? (
              name
            ) : (
              <a href={hrefOf(editor)} className="hover:underline">
                {name}
              </a>
            )}
          </h3>
          <StatusBadge
            tone={rule.enabled ? "success" : "neutral"}
            icon={rule.enabled ? CircleCheck : CircleOff}
            label={t(rule.enabled ? "rule.enabled" : "rule.disabled")}
          />
          <Badge icon={StandingIcon} {...(rule.standing === "shadow" ? { tone: "info" } : {})}>
            {t(standingKey(rule.standing))}
          </Badge>
          {fellBack === null ? null : (
            <StatusBadge tone="warning" icon={OctagonAlert} label={t("rule.fellBack")} />
          )}
          {held === 0 ? null : (
            <StatusBadge tone="waiting" icon={Hourglass} label={t("rule.held", { count: held })} />
          )}
          {mine ? null : <Badge>{t("rule.ofPlugin", { owner: words.owner(rule.owner) })}</Badge>}
          {ownerGone ? (
            <StatusBadge tone="warning" icon={PlugZap} label={t("rule.ownerGone")} />
          ) : null}
        </div>
        {ownerGone ? (
          <p className="text-small text-secondary">
            {t("rule.ownerGoneWhy", { owner: words.owner(rule.owner) })}
          </p>
        ) : null}
        {fellBack === null ? null : (
          <p className="flex flex-wrap items-baseline gap-x-2 text-small text-secondary">
            <span>{t("rule.fellBackWhy")}</span>
            <a href={hrefOf(runRoute(fellBack.run))} className="text-link hover:underline">
              {t("rule.fellBackRun")}
            </a>
          </p>
        )}
        <Facts>
          <Fact term={t("rule.on")}>
            {rule.schedule === undefined ? (
              <EventChips on={rule.on} words={words} />
            ) : (
              <span className="text-primary">{text(whenText(rule.schedule.when))}</span>
            )}
          </Fact>
          {conditions.length === 0 ? null : (
            <Fact term={t("rule.conditions")}>
              <span className="flex min-w-0 flex-col gap-0.5">
                {conditions.map((line, index) => (
                  <span key={index} className="text-primary">
                    {line}
                  </span>
                ))}
              </span>
            </Fact>
          )}
          {pace.length === 0 ? null : (
            <Fact term={t("rule.pace")}>
              <span className="flex min-w-0 flex-col gap-0.5">
                {pace.map((line) => (
                  <span key={line} className="text-primary">
                    {line}
                  </span>
                ))}
              </span>
            </Fact>
          )}
          <Fact term={t("rule.launches")}>
            <SubjectWords rule={rule} words={words} />
          </Fact>
          <Fact term={t("rule.lastFiring")}>
            <LastFiring last={last} />
          </Fact>
        </Facts>
        {rule.allowed !== null && (rule.standing === "changed" || rule.standing === "unknown") ? (
          <SightChanges
            allowed={rule.allowed}
            sight={rule.standing === "unknown" ? null : rule.sight}
            actions={
              rule.standing === "changed" ? (
                <AgainButton
                  rule={rule}
                  title={titleRef}
                  onAllowed={() => setTold(t("allow.confirmed", { rule: name }))}
                />
              ) : undefined
            }
          />
        ) : null}
        <p aria-live="polite" className="sr-only">
          {told}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {rule.standing === "shadow" ? (
          <GoLiveButton rule={rule} />
        ) : rule.standing !== "unknown" && words.dryRuns(rule.subject.kind) ? (
          <DryRunAgainButton rule={rule} />
        ) : null}
        {mine ? <EnabledSwitch rule={rule} /> : null}
        {last === undefined ? null : (
          <Button
            size="sm"
            variant="ghost"
            icon={History}
            href={hrefOf(ruleHistoryRoute(`${rule.owner}/${rule.id}`))}
            aria-label={t("rule.historyNamed", { name })}
          >
            {t("rule.history")}
          </Button>
        )}
        {editor === undefined ? null : (
          <Button
            size="sm"
            variant="ghost"
            icon={Pencil}
            href={hrefOf(editor)}
            aria-label={t("rule.editNamed", { name })}
          >
            {t("rule.edit")}
          </Button>
        )}
        {mine ? <DeleteButton rule={rule} /> : null}
      </div>
    </li>
  )
}
